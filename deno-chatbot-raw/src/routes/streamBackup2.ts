import { Router, RouterContext } from "jsr:@oak/oak";
// import { authMiddleware } from "../middleware/auth.ts";
// import { jweDecryptMiddleware } from "../middleware/jwe.ts";
import { formatSSE } from "../utils/sse_formatter.ts";
import { StreamManager } from "../utils/stream_manager.ts";
import { generate_id } from "../utils/generete_id.ts";
import {
  mapProviderModelToOpenAI,
  convertToOpenAIFormat,
  streamOpenAIResponse,
  generateOpenAIResponse,
} from "../utils/openai.ts";
import {
  chatRequestSchema,
  generateResponseSchema,
  sseChunkSchema,
  type ChatRequest,
  type GenerateResponse,
} from "../utils/types.ts";
import { artifactTools, type CreateDocumentArgs } from "../utils/artifact_tools.ts";
import { generateArtifactContent } from "../utils/artifact_handlers.ts";

export function createStreamRouter(streamManager: StreamManager | null) {
  const router = new Router({ prefix: "/api/chat" })
    // .use(authMiddleware)
    // .use(jweDecryptMiddleware);

  // POST /api/chat/stream - Streaming endpoint
  router.post("/stream", async (ctx: RouterContext<"/stream">) => {
    console.log("[LINE 19][stream.ts] POST /api/chat/stream - Request received");
    console.log("[LINE 19][stream.ts] POST /api/chat/stream - Request headers:", Object.fromEntries(ctx.request.headers.entries()));
    try {
      // const rawBody = await ctx.request.body.json().catch(() => null);
      // console.log("[LINE 22][stream.ts] POST /api/chat/stream - Request body received:", JSON.stringify(rawBody, null, 2).substring(0, 500));

      // // Validate request body with Zod
      // const validationResult = chatRequestSchema.safeParse(rawBody);
      // if (!validationResult.success) {
      //   console.log("[LINE 26][stream.ts] POST /api/chat/stream - Invalid request:", validationResult.error.issues);
      //   ctx.response.status = 400;
      //   ctx.response.body = {
      //     error: "Invalid request body. Expected { providerModelId, messages?, system?, tools?, maxTokens?, temperature?, ... }",
      //     details: validationResult.error.issues,
      //   };
      //   return;
      // }

      // const body: ChatRequest = validationResult.data;
      const body = ctx.state.decryptedBody as ChatRequest;
      const { providerModelId, ...options } = body;
      console.log("[LINE 33][stream.ts] POST /api/chat/stream - Processing request:", {
        providerModelId,
        messageCount: options.messages?.length || 0,
        messages: options.messages?.map((m) => ({
          role: m.role,
          contentPreview: typeof m.content === "string" ? m.content.substring(0, 50) : String(m.content).substring(0, 50),
        })),
        hasSystem: !!options.system,
        systemPreview: options.system?.substring(0, 50),
        maxTokens: options.maxTokens,
        temperature: options.temperature,
        hasTools: !!options.tools,
      });

      const openAIModel = mapProviderModelToOpenAI(providerModelId);
      console.log("[LINE 42][stream.ts] POST /api/chat/stream - Mapped model:", providerModelId, "->", openAIModel);
      
      // Merge client tools with artifact tools (artifact tools take precedence)
      const mergedTools = {
        ...artifactTools.reduce((acc, tool) => {
          acc[tool.function.name] = {
            description: tool.function.description,
            parameters: tool.function.parameters,
          };
          return acc;
        }, {} as Record<string, { description?: string; parameters?: Record<string, unknown> }>),
        ...(options.tools || {}),
      };
      
      const openAIOptions = convertToOpenAIFormat({
        ...options,
        tools: mergedTools,
      });

      const encoder = new TextEncoder();
      let chunkCount = 0;
      const chunkTypes: Record<string, number> = {};

      // Create a ReadableStream that streams OpenAI response as SSE
      const stream = new ReadableStream({
        async start(controller) {
          try {
            console.log("[LINE 52][stream.ts] POST /api/chat/stream - Starting stream");
            // Stream OpenAI response and convert to SSE format
            for await (const chunk of streamOpenAIResponse(openAIModel, openAIOptions)) {
              chunkCount++;
              const chunkType = chunk.type || "unknown";
              chunkTypes[chunkType] = (chunkTypes[chunkType] || 0) + 1;
              
              // Log chunk details before formatting
              const isToolCall = chunk.type === "tool-call";
              console.log(`[LINE 56][stream.ts] POST /api/chat/stream - Chunk ${chunkCount} received:`, {
                type: chunkType,
                hasDelta: !!(chunk.delta || chunk.textDelta),
                deltaPreview: (chunk.delta || chunk.textDelta || "").substring(0, 50),
                finishReason: chunk.finishReason,
                hasUsage: !!chunk.usage,
                isToolCall,
              });
              
              // Handle tool calls for artifact creation
              if (isToolCall && chunk.toolName) {
                const toolName = chunk.toolName;
                const args = chunk.args;
                
                if (toolName === "createDocument" && args) {
                  try {
                    const createDocArgs = args as CreateDocumentArgs;
                    console.log(`[LINE 62][stream.ts] POST /api/chat/stream - Creating ${createDocArgs.kind} artifact:`, createDocArgs.title);
                    
                    // Initialize artifact with metadata
                    const documentId = generate_id();
                    controller.enqueue(encoder.encode(formatSSE({ type: "data-kind", data: createDocArgs.kind })));
                    controller.enqueue(encoder.encode(formatSSE({ type: "data-id", data: documentId })));
                    controller.enqueue(encoder.encode(formatSSE({ type: "data-title", data: createDocArgs.title })));
                    controller.enqueue(encoder.encode(formatSSE({ type: "data-clear", data: null })));
                    
                    // Generate and stream artifact content
                    for await (const artifactChunk of generateArtifactContent(
                      createDocArgs.kind,
                      createDocArgs.title,
                      openAIModel
                    )) {
                      controller.enqueue(encoder.encode(formatSSE(artifactChunk)));
                    }
                    
                    // Signal artifact completion
                    controller.enqueue(encoder.encode(formatSSE({ type: "data-finish", data: null })));
                    
                    console.log(`[LINE 71][stream.ts] POST /api/chat/stream - Finished creating ${createDocArgs.kind} artifact`);
                    continue;
                  } catch (error) {
                    console.error("[stream.ts] Error generating artifact:", error);
                    controller.enqueue(encoder.encode(formatSSE({
                      type: "error",
                      error: error instanceof Error ? error.message : "Unknown error",
                    })));
                  }
                }
              }
              
              // Validate chunk with Zod (optional - logs warnings but doesn't block)
              // const chunkValidation = sseChunkSchema.safeParse(chunk);
              // if (!chunkValidation.success) {
              //   console.warn(`[stream.ts] POST /api/chat/stream - Invalid chunk format:`, chunkValidation.error.issues);
              // }
              
              const sseChunk = formatSSE(chunk);
              // Log the actual SSE string being sent (first 200 chars)
              console.log(`[LINE 58][stream.ts] POST /api/chat/stream - Enqueuing SSE chunk ${chunkCount}:`, sseChunk.substring(0, 200));
              
              controller.enqueue(encoder.encode(sseChunk));
              
              if (chunk.type === "finish") {
                console.log("[LINE 60][stream.ts] POST /api/chat/stream - Stream finished:", {
                  totalChunks: chunkCount,
                  chunkTypes,
                  finishReason: chunk.finishReason,
                  usage: chunk.usage,
                });
              }
            }

            console.log("[LINE 69][stream.ts] POST /api/chat/stream - Stream completed successfully:", {
              totalChunks: chunkCount,
              chunkTypes,
            });
            controller.close();
          } catch (error) {
            console.error("[LINE 72][stream.ts] POST /api/chat/stream - Error in stream:", error);
            const errorChunk = formatSSE({
              type: "error",
              error: error instanceof Error ? error.message : "Unknown error",
            });
            controller.enqueue(encoder.encode(errorChunk));
            controller.error(error);
          }
        },
      });

      // Set SSE headers
      ctx.response.headers.set("Content-Type", "text/event-stream");
      ctx.response.headers.set("Cache-Control", "no-cache");
      ctx.response.headers.set("Connection", "keep-alive");
      ctx.response.headers.set("X-Accel-Buffering", "no");

      console.log("[LINE 89][stream.ts] POST /api/chat/stream - Stream started, sending response");
      ctx.response.body = stream;
    } catch (error) {
      console.error("[LINE 91][stream.ts] POST /api/chat/stream - Error:", error);
      ctx.response.status = error instanceof Error && error.message.includes("OPENAI_API_KEY")
        ? 401
        : error instanceof Error && error.message.includes("400")
        ? 400
        : 500;
      ctx.response.body = {
        error: error instanceof Error ? error.message : "Internal server error",
      };
    }
  });

  // POST /api/chat/generate - Non-streaming endpoint
  router.post("/generate", async (ctx: RouterContext<"/generate">) => {
    console.log("[LINE 105][stream.ts] POST /api/chat/generate - Request received");
    try {
      // const rawBody = await ctx.request.body.json().catch(() => null);

      // // Validate request body with Zod
      // console.log("[LINE 106][stream.ts] POST /api/chat/generate - Request body received:", JSON.stringify(rawBody, null, 2).substring(0, 500));
      // const validationResult = chatRequestSchema.safeParse(rawBody);
      // if (!validationResult.success) {
      //   console.log("[LINE 110][stream.ts] POST /api/chat/generate - Invalid request:", validationResult.error.issues);
      //   ctx.response.status = 400;
      //   ctx.response.body = {
      //     error: "Invalid request body. Expected { providerModelId, messages?, system?, tools?, maxTokens?, temperature?, ... }",
      //     details: validationResult.error.issues,
      //   };
      //   return;
      // }

      // const body: ChatRequest = validationResult.data;
      const body = ctx.state.decryptedBody as ChatRequest;
      const { providerModelId, ...options } = body;
      console.log("[LINE 119][stream.ts] POST /api/chat/generate - Processing request:", {
        providerModelId,
        messageCount: options.messages?.length || 0,
        hasSystem: !!options.system,
        maxTokens: options.maxTokens,
        temperature: options.temperature,
      });

      const openAIModel = mapProviderModelToOpenAI(providerModelId);
      console.log("[LINE 128][stream.ts] POST /api/chat/generate - Mapped model:", providerModelId, "->", openAIModel);
      const openAIOptions = convertToOpenAIFormat(options);

      console.log("[LINE 132][stream.ts] POST /api/chat/generate - Calling OpenAI API");
      const result = await generateOpenAIResponse(openAIModel, openAIOptions);
      console.log("[LINE 133][stream.ts] POST /api/chat/generate - OpenAI response received:", {
        finishReason: result.finishReason,
        usage: result.usage,
        contentItems: result.content?.length || 0,
      });

      ctx.response.headers.set("Content-Type", "application/json");

      // Validate response with Zod
      // const responseValidation = generateResponseSchema.safeParse(result);
      // if (!responseValidation.success) {
      //   console.warn("[stream.ts] POST /api/chat/generate - Invalid response format:", responseValidation.error.issues);
      //   // Still send the result even if validation fails (backend shouldn't block)
      // }
      
      ctx.response.body = result as GenerateResponse;
      console.log("[LINE 141][stream.ts] POST /api/chat/generate - Response sent successfully");
    } catch (error) {
      console.error("[LINE 143][stream.ts] POST /api/chat/generate - Error:", error);
      ctx.response.status = error instanceof Error && error.message.includes("OPENAI_API_KEY")
        ? 401
        : error instanceof Error && error.message.includes("400")
        ? 400
        : 500;
      ctx.response.body = {
        error: error instanceof Error ? error.message : "Internal server error",
      };
    }
  });

  // GET /api/chat/:chatId/stream - Resume a stream
  router.get("/:chatId/stream", async (ctx: RouterContext<"/:chatId/stream">) => {
    const { chatId } = ctx.params;
    console.log("[LINE 115][stream.ts] GET /api/chat/:chatId/stream - Request received, chatId:", chatId);
    try {
      if (!streamManager) {
        console.log("[LINE 117][stream.ts] GET /api/chat/:chatId/stream - StreamManager not available");
        ctx.response.status = 204;
        return;
      }

      if (!chatId) {
        console.log("[LINE 124][stream.ts] GET /api/chat/:chatId/stream - Invalid request: chatId is required");
        ctx.response.status = 400;
        ctx.response.body = {
          status: "error",
          message: "chatId is required",
        };
        return;
      }

      // Get latest streamId for this chat
      console.log("[LINE 134][stream.ts] GET /api/chat/:chatId/stream - Getting latest streamId for chatId:", chatId);
      const streamId = await streamManager.getLatestStreamId(chatId);

      if (!streamId) {
        console.log("[LINE 136][stream.ts] GET /api/chat/:chatId/stream - No streamId found for chatId:", chatId);
        ctx.response.status = 204;
        return;
      }

      console.log("[LINE 142][stream.ts] GET /api/chat/:chatId/stream - StreamId found:", streamId);
      // Get stream status
      const status = await streamManager.getStreamStatus(streamId);
      console.log("[LINE 142][stream.ts] GET /api/chat/:chatId/stream - Stream status:", {
        exists: status.exists,
        complete: status.complete,
        lastPosition: status.metadata?.lastPosition,
      });

      if (!status.exists) {
        console.log("[LINE 144][stream.ts] GET /api/chat/:chatId/stream - Stream does not exist:", streamId);
        ctx.response.status = 204;
        return;
      }

      // If stream is complete, return empty stream
      if (status.complete) {
        console.log("[LINE 150][stream.ts] GET /api/chat/:chatId/stream - Stream is complete, returning empty stream");
        ctx.response.status = 200;
        ctx.response.headers.set("Content-Type", "text/event-stream");
        ctx.response.body = new ReadableStream({
          start(controller) {
            controller.close();
          },
        });
        return;
      }

      // Read chunks from Redis starting from last position
      const fromPosition = status.metadata?.lastPosition || 0;
      console.log("[LINE 162][stream.ts] GET /api/chat/:chatId/stream - Reading chunks from position:", fromPosition);
      const chunkStream = await streamManager.readChunks(streamId, fromPosition);

      // Set SSE headers
      ctx.response.headers.set("Content-Type", "text/event-stream");
      ctx.response.headers.set("Cache-Control", "no-cache");
      ctx.response.headers.set("Connection", "keep-alive");
      ctx.response.headers.set("X-Stream-Id", streamId);

      console.log("[LINE 171][stream.ts] GET /api/chat/:chatId/stream - Resuming stream:", streamId);
      ctx.response.body = chunkStream;
    } catch (error) {
      console.error("[LINE 173][stream.ts] GET /api/chat/:chatId/stream - Error:", error);
      ctx.response.status = 500;
      ctx.response.body = {
        status: "error",
        message: "Internal server error",
      };
    }
  });

  // Keep the hello endpoint for testing
  router.get("/hello", (ctx: RouterContext<"/hello">) => {
    console.log("[LINE 183][stream.ts] GET /api/chat/hello - Request received");
    ctx.response.body = "Hello, world!";
    console.log("[LINE 184][stream.ts] GET /api/chat/hello - Response sent");
  });

  return router;
}