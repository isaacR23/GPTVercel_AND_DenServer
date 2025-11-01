import { Router, RouterContext } from "jsr:@oak/oak";
// import { authMiddleware } from "../middleware/auth.ts";
// import { jweDecryptMiddleware } from "../middleware/jwe.ts";
import { formatSSE } from "../utils/sse_formatter.ts";
import { StreamManager } from "../utils/stream_manager.ts";
import {
  mapProviderModelToOpenAI,
  convertToOpenAIFormat,
  streamOpenAIResponse,
  generateOpenAIResponse,
} from "../utils/openai.ts";
import { artifactTools, type CreateDocumentArgs } from "../utils/artifact_tools.ts";
import { generateArtifactContent } from "../utils/artifact_handlers.ts";
import { generate_id } from "../utils/generete_id.ts";
import { logger } from "../utils/logger.ts";

export function createStreamRouter(streamManager: StreamManager | null) {
  const router = new Router({ prefix: "/api/chat" })
    // .use(authMiddleware)
    // .use(jweDecryptMiddleware);

  // POST /api/chat/stream - Streaming endpoint
  router.post("/stream", async (ctx: RouterContext<"/stream">) => {

    try {
      const body = await ctx.request.body.json().catch(() => null);

      if (!body || !body.providerModelId) {
        console.log("[LINE 23][stream.ts] POST /api/chat/stream - Invalid request: missing providerModelId");
        ctx.response.status = 400;
        ctx.response.body = {
          error: "Invalid request body. Expected { providerModelId, messages?, system?, tools?, maxTokens?, temperature?, ... }",
        };
        return;
      }

      const { providerModelId, ...options } = body;

      const openAIModel = mapProviderModelToOpenAI(providerModelId);
      console.log("[LINE 42][stream.ts] POST /api/chat/stream - Mapped model:", providerModelId, "->", openAIModel);
      
      // Merge client tools with artifact tools (artifact tools take precedence)
      // Convert tools array to object format if needed
      let toolsObject: Record<string, { description?: string; parameters?: Record<string, unknown> }> = {};
      
      if (options.tools) {
        if (Array.isArray(options.tools)) {
          // Convert array format to object format
          for (const tool of options.tools) {
            if (tool.type === "function" && tool.name) {
              toolsObject[tool.name] = {
                description: tool.description,
                parameters: tool.inputSchema || tool.parameters || {},
              };
            }
          }
        } else if (typeof options.tools === "object") {
          // Already an object format
          toolsObject = options.tools;
        }
      }
      
      const mergedTools = {
        ...artifactTools.reduce((acc, tool) => {
          acc[tool.function.name] = {
            description: tool.function.description,
            parameters: tool.function.parameters,
          };
          return acc;
        }, {} as Record<string, { description?: string; parameters?: Record<string, unknown> }>),
        ...toolsObject,
      };
      logger("[LINE 72][stream.ts] POST /api/chat/stream",`- options: ${JSON.stringify(options)} - mergedTools: ${JSON.stringify(mergedTools)}`);
      const openAIOptions = convertToOpenAIFormat({
        ...options,
        tools: mergedTools,
      });
      logger("[LINE 78][stream.ts] POST /api/chat/stream",`- openAIOptions: ${JSON.stringify(openAIOptions)}`);

      // DEFENSIVE: If no messages but tools are provided, this might be a malformed request
      // Add a default message to trigger tool usage ONLY if we don't have any user messages
      if (openAIOptions.messages.length === 0 && openAIOptions.tools && openAIOptions.tools.length > 0) {
        console.log("[DEBUG][stream.ts] No messages provided but tools available - adding default message");
        
        // Check if createDocument tool is available and create a more specific message
        const hasCreateDocument = openAIOptions.tools.some(tool => tool.function.name === "createDocument");
        if (hasCreateDocument) {
          openAIOptions.messages.push({
            role: "user",
            content: "I need help creating a document. Please use the createDocument tool to create an appropriate document for me. If this is for an essay, use kind 'text'. If this is for code, use kind 'code'. If this is for data or spreadsheet, use kind 'sheet'."
          });
        } else {
          openAIOptions.messages.push({
            role: "user",
            content: "Please help me create a document. Use the appropriate tool to create what I need."
          });
        }
      } else if (openAIOptions.messages.length > 0) {
        console.log("[DEBUG][stream.ts] Messages found, checking if user message exists");
        const hasUserMessage = openAIOptions.messages.some(m => m.role === "user");
        if (!hasUserMessage && openAIOptions.tools && openAIOptions.tools.length > 0) {
          console.log("[DEBUG][stream.ts] No user message found but tools available - adding default user message");
          openAIOptions.messages.push({
            role: "user",
            content: "Please help me create a document using the available tools."
          });
        }
      }

      const encoder = new TextEncoder();
      let chunkCount = 0;
      const chunkTypes: Record<string, number> = {};

      logger("[LINE 114][stream.ts] POST /api/chat/stream",`- streamOpenAIResponse: ${JSON.stringify({openAIModel, openAIOptions})}`);
      // Create a ReadableStream that streams OpenAI response as SSE
      const stream = new ReadableStream({
        async start(controller) {
          try {
            // Stream OpenAI response and convert to SSE format
            try {
              for await (const chunk of streamOpenAIResponse(openAIModel, openAIOptions)) {
                logger("[LINE 122][stream.ts] POST /api/chat/stream",`- chunk: ${JSON.stringify(chunk)}`);
                chunkCount++;
                const chunkType = chunk.type || "unknown";
                chunkTypes[chunkType] = (chunkTypes[chunkType] || 0) + 1;
                
                // Log chunk details before formatting
                const isToolCall = chunk.type === "tool-call";
                
                // Handle tool calls for artifact creation
                if (isToolCall && chunk.toolName && chunk.args && typeof chunk.args === "object") {
                  const toolName = chunk.toolName;
                  const args = chunk.args as Record<string, unknown>;
                  
                  // Forward tool-call event to frontend BEFORE processing
                  const sseChunk = formatSSE(chunk);
                  controller.enqueue(encoder.encode(sseChunk));
                  
                  if (toolName === "createDocument" && args) {
                    try {
                      const createDocArgs = args as unknown as CreateDocumentArgs;
                      
                      // Validate required fields before proceeding
                      if (!createDocArgs || typeof createDocArgs !== "object" || !createDocArgs.kind || !createDocArgs.title) {
                        console.warn("[stream.ts] Invalid createDocument args:", createDocArgs);
                        continue;
                      }
                      
                      console.log(`[LINE 62][stream.ts] POST /api/chat/stream - Creating ${createDocArgs.kind} artifact:`, createDocArgs.title);
                                          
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
                
                const sseChunk = formatSSE(chunk);
                controller.enqueue(encoder.encode(sseChunk));
                
              }
            } catch (streamError) {
              console.error("[stream.ts] Error in streamOpenAIResponse:", streamError);
              console.error("[stream.ts] Error stack:", streamError instanceof Error ? streamError.stack : "No stack");
              throw streamError; // Re-throw to be caught by outer catch
            }

            controller.close();
          } catch (error) {
            console.error("[LINE 72][stream.ts] POST /api/chat/stream - Error in stream:", error);
            console.error("[LINE 72][stream.ts] Error details:", {
              message: error instanceof Error ? error.message : String(error),
              stack: error instanceof Error ? error.stack : undefined,
            });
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
      const body = await ctx.request.body.json().catch(() => null);

      if (!body || !body.providerModelId) {
        console.log("[LINE 110][stream.ts] POST /api/chat/generate - Invalid request: missing providerModelId");
        ctx.response.status = 400;
        ctx.response.body = {
          error: "Invalid request body. Expected { providerModelId, messages?, system?, tools?, maxTokens?, temperature?, ... }",
        };
        return;
      }

      const { providerModelId, ...options } = body;
      console.log("[LINE 119][stream.ts] POST /api/chat/generate - Processing request:", {
        providerModelId,
        messageCount: options.messages?.length || 0,
        hasSystem: !!options.system,
        maxTokens: options.maxTokens,
        temperature: options.temperature,
      });

      const openAIModel = mapProviderModelToOpenAI(providerModelId);
      logger("[LINE 246][stream.ts] POST /api/chat/generate",`- openAIModel: ${options}`);
      const openAIOptions = convertToOpenAIFormat(options);
      logger("[LINE 247][stream.ts] POST /api/chat/generate",`- openAIOptions: ${JSON.stringify(openAIOptions)}`);
      console.log("[LINE 132][stream.ts] POST /api/chat/generate - Calling OpenAI API");
      const result = await generateOpenAIResponse(openAIModel, openAIOptions);

      logger("[LINE 253][stream.ts] POST /api/chat/generate",`- result: ${JSON.stringify(result)}`);

      ctx.response.headers.set("Content-Type", "application/json");
      ctx.response.body = result;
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