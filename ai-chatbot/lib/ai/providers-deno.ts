/**
 * Deno Backend Language Model Provider
 * 
 * This file implements a LanguageModelV2 provider that proxies requests to a Deno backend server.
 * The Deno backend handles actual AI provider connections (e.g., xAI/Grok, OpenAI) and streams
 * responses back as Server-Sent Events (SSE).
 * 
 * HOW IT WORKS:
 * 
 * 1. STREAMING FLOW:
 *    Frontend (AI SDK) → This Provider → Deno Backend → AI Provider (xAI/Grok/etc)
 *                     ← SSE Stream ←        ← Response chunks
 * 
 * 2. SSE STREAM PARSING:
 *    - The Deno backend sends SSE-formatted chunks: `data: {"type":"text-delta",...}\n\n`
 *    - We read the stream chunk by chunk, decode UTF-8, and accumulate in a buffer
 *    - We split on `\n\n` to extract complete SSE messages
 *    - Each message is parsed as JSON and validated against Zod schemas
 * 
 * 3. EVENT SEQUENCE HANDLING:
 *    The AI SDK requires a specific sequence of events:
 *    - text-start: Marks the beginning of a new text message (with unique ID)
 *    - text-delta: Incremental text chunks that append to the message
 *    - text-end: Marks the end of the text message
 *    - finish: Final event with usage statistics
 * 
 *    NOTE: The Deno backend only sends `text-delta` and `finish` events.
 *    We auto-emit `text-start` when we see the first `text-delta` with a new message ID,
 *    and we auto-emit `text-end` before `finish` to ensure the SDK receives the complete sequence.
 * 
 * 4. UI UPDATE PROCESS:
 *    a) User sends message → Frontend calls AI SDK's streamText()
 *    b) AI SDK calls this provider's doStream() method
 *    c) We fetch from Deno backend `/api/chat/stream` endpoint
 *    d) Deno backend streams SSE chunks back
 *    e) We parse, validate, and emit events in the correct sequence:
 *       - text-start: UI creates new message container
 *       - text-delta: UI appends each chunk to the message (real-time streaming effect)
 *       - text-end: UI finalizes the message
 *       - finish: UI shows completion status and token usage
 *    f) AI SDK's streamText() processes our ReadableStream and updates React state
 *    g) React re-renders UI with each text-delta, creating the streaming effect
 * 
 * 5. DATA NORMALIZATION:
 *    - The Deno backend may send either `delta` or `textDelta` fields
 *    - We normalize to always include both for compatibility
 *    - All data is validated against Zod schemas before being passed to the SDK
 * 
 * 6. ERROR HANDLING:
 *    - Invalid SSE chunks are logged and skipped (non-fatal)
 *    - Stream read errors close the controller with error state
 *    - Validation errors throw exceptions that propagate to the SDK
 */

import type { LanguageModel } from "ai";
import type { LanguageModelV2StreamPart } from "@ai-sdk/provider";
import { z } from "zod";

const DENO_BACKEND_URL =
  process.env.DENO_BACKEND_URL ||
  process.env.NEXT_PUBLIC_DENO_BACKEND_URL ||
  "https://deno-test.com";

/**
 * Zod schemas for validating LanguageModelV2StreamPart events
 * 
 * These schemas ensure type safety and data integrity. Every stream part
 * emitted to the AI SDK must match one of these schemas.
 * 
 * Stream Part Types:
 * - text-start: Beginning of a text message (requires id)
 * - text-delta: Incremental text chunk (requires id and delta/textDelta)
 * - text-end: End of a text message (requires id)
 * - tool-call: AI requests a tool/function call
 * - tool-result: Result from a tool execution
 * - finish: Stream completion with usage stats
 * - error: Stream error occurred
 */
const usageSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
});

const textStartSchema = z.object({
  type: z.literal("text-start"),
  id: z.string().min(1),
});

const textDeltaSchema = z.object({
  type: z.literal("text-delta"),
  id: z.string().min(1),
  delta: z.string(),
  textDelta: z.string().optional(),
});

const textEndSchema = z.object({
  type: z.literal("text-end"),
  id: z.string().min(1),
});

const toolCallSchema = z.object({
  type: z.literal("tool-call"),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  args: z.unknown(),
  input: z.unknown().optional(),
});

const toolResultSchema = z.object({
  type: z.literal("tool-result"),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  result: z.unknown(),
});

const finishSchema = z.object({
  type: z.literal("finish"),
  finishReason: z.enum(["stop", "length", "content-filter", "tool-calls", "error"]),
  usage: usageSchema,
});

const errorSchema = z.object({
  type: z.literal("error"),
  error: z.string(),
});

const streamPartSchema = z.discriminatedUnion("type", [
  textStartSchema,
  textDeltaSchema,
  textEndSchema,
  toolCallSchema,
  toolResultSchema,
  finishSchema,
  errorSchema,
]);

type StreamPart = z.infer<typeof streamPartSchema>;

/**
 * Validates and enqueues a stream part to the ReadableStream
 * 
 * This function ensures data integrity by:
 * 1. Validating the stream part against the Zod schema
 * 2. Logging the validated part for debugging
 * 3. Enqueueing it to the stream controller (which the AI SDK consumes)
 * 
 * If validation fails, an error is thrown and the stream is terminated.
 * This prevents invalid data from reaching the UI.
 */
function validateAndEnqueue(
  controller: ReadableStreamDefaultController<LanguageModelV2StreamPart>,
  part: unknown,
  lineNumber: string
): void {
  try {
    // Log tool-call structure before validation
    console.log(`[IMPORTANT][providers-deno.ts][158] Validating part: ${JSON.stringify(part)}`);
    
    const validatedPart = streamPartSchema.parse(part);

    controller.enqueue(validatedPart as LanguageModelV2StreamPart);
  } catch (error) {
    // Enhanced error logging with tool-call structure
    if (part && typeof part === "object" && (part as any).type === "tool-call") {
      const toolCallPart = part as any;
      console.error(`[providers-deno.ts][${lineNumber}] Stream part validation failed (tool-call) - part: ${JSON.stringify(part)}, args: ${JSON.stringify(toolCallPart.args)}, input: ${JSON.stringify(toolCallPart.input)}, error:`, error);
    } else {
      console.error(`[providers-deno.ts][${lineNumber}] Stream part validation failed:`, error, `part:`, part);
    }
    throw new Error(
      `[providers-deno.ts] Invalid stream part at ${lineNumber}: ${error instanceof Error ? error.message : "Unknown error"}`
    );
  }
}

/**
 * Creates a LanguageModelV2 that proxies requests to the Deno backend
 * The Deno backend handles the actual provider connections (e.g., xAI/grok models)
 */
export function createDenoLanguageModel(
  providerModelId: string
): LanguageModel {
  return {
    specificationVersion: "v2",
    provider: "deno-backend",
    modelId: providerModelId,
    defaultObjectGenerationMode: "tool",
    supportedUrls: {},
    supportsImageUrls: false,
    supportsStructuredOutputs: false,
    /**
     * Streams a chat completion request to the Deno backend
     * 
     * This method:
     * 1. Constructs the request payload (providerModelId + options from AI SDK)
     * 2. Fetches from Deno backend `/api/chat/stream` endpoint
     * 3. Creates a ReadableStream that parses SSE chunks
     * 4. Normalizes and validates each chunk
     * 5. Emits events in the correct sequence (text-start → text-delta → text-end → finish)
     * 6. Returns the stream to the AI SDK for consumption
     * 
     * The AI SDK consumes this stream and triggers React re-renders with each text-delta,
     * creating the real-time streaming effect in the UI.
     */
    async doStream(options: any) {
      try {
        const requestBody = {
          providerModelId,
          ...options,
        };

        console.log("[IMPORTANT][providers-deno.ts][116] Request payload:", JSON.stringify(requestBody));

        const response = await fetch(`${DENO_BACKEND_URL}/api/chat/stream`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(requestBody),
        });


        console.log("[IMPORTANT][providers-deno.ts][141] Response:", JSON.stringify(response));
        if (!response.ok) {
          const errorText = await response.text().catch(() => response.statusText);
          throw new Error(
            `[providers-deno.ts] Deno backend error: ${response.status} ${errorText}`
          );
        }

        if (!response.body) {
          throw new Error("[providers-deno.ts] No response body from Deno backend");
        }


        /**
         * SSE STREAM PROCESSING:
         * 
         * The ReadableStream reads chunks from the Deno backend's SSE stream and:
         * 1. Decodes UTF-8 bytes into text
         * 2. Accumulates chunks in a buffer (SSE messages can be split across network packets)
         * 3. Splits on `\n\n` to extract complete SSE messages
         * 4. Parses JSON from `data: {...}` lines
         * 5. Normalizes data format (handles both `delta` and `textDelta` fields)
         * 6. Auto-emits missing events (text-start, text-end) to satisfy AI SDK requirements
         * 7. Validates and enqueues each event to the controller
         * 
         * The controller is consumed by the AI SDK, which updates React state,
         * triggering UI re-renders with each text-delta event.
         */
        const stream = new ReadableStream({
          async start(controller) {
            try {
              const reader = response.body!.getReader();
              const decoder = new TextDecoder();
              let buffer = "";

              /**
               * STATE TRACKING:
               * - currentMessageId: Tracks which message we're currently streaming
               * - hasStartedText: Whether we've emitted text-start for the current message
               * 
               * These are needed because the Deno backend doesn't send text-start/text-end events.
               * We auto-emit them to ensure the AI SDK receives the required event sequence.
               */
              let currentMessageId: string | null = null;
              let hasStartedText = false;
              try {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) {
                    
                    break;
                  }

                  const chunk = decoder.decode(value, { stream: true });
                  
                  
                  /**
                   * SSE MESSAGE EXTRACTION:
                   * - SSE messages are separated by `\n\n`
                   * - Split buffer to extract complete messages
                   * - Keep incomplete messages in buffer for next iteration
                   */
                  buffer += chunk;
                  const lines = buffer.split("\n\n");
                  buffer = lines.pop() || "";

                  for (const line of lines) {
                    // SSE format: `data: {"type":"text-delta",...}\n\n`
                    if (line.trim() && line.startsWith("data: ")) {
                      try {
                        const rawData = line.slice(6); // Remove "data: " prefix
                        
                        const data = JSON.parse(rawData);
                        
                        // Log parsed data, especially tool-call structures
                        if (data.type === "tool-call") {
                          console.log(`[LINE 287][providers-deno.ts] Parsed tool-call - args: ${JSON.stringify(data.args)}, input: ${JSON.stringify(data.input)}, hasArgs: ${data.args !== undefined}, hasInput: ${data.input !== undefined}`);
                        }

                        // Skip artifact-specific chunks (they're handled separately by artifact system)
                        if (data.type && data.type.startsWith("data-")) {
                          // These are artifact chunks (data-textDelta, data-codeDelta, data-finish, etc.)
                          // They're not part of the AI SDK stream schema, so skip them
                          continue;
                        }

                        // Normalize data format for validation
                        let normalizedData: unknown = data;

                        /**
                         * TEXT-DELTA HANDLING:
                         * 
                         * The Deno backend sends text-delta events but NOT text-start events.
                         * The AI SDK requires text-start before any text-delta to initialize the message.
                         * 
                         * We auto-emit text-start when:
                         * - We see the first text-delta with a new message ID, OR
                         * - We haven't emitted text-start for the current message yet
                         * 
                         * This ensures the SDK receives: text-start → text-delta → text-delta → ...
                         * 
                         * UI IMPACT:
                         * - text-start: UI creates new message bubble/container
                         * - text-delta: UI appends chunk to message (creates streaming effect)
                         */
                        if (data.type === "text-delta") {
                          const messageId = data.id || "default";
                          
                          // If this is a new message ID, emit text-start first
                          if (currentMessageId !== messageId || !hasStartedText) {
                            // Emit text-start for the new message
                            
                            validateAndEnqueue(controller, {
                              type: "text-start",
                              id: messageId,
                            }, "199");
                            
                            currentMessageId = messageId;
                            hasStartedText = true;
                          }
                          
                          // Normalize: ensure both delta and textDelta are present
                          // (Deno backend may send either field)
                          normalizedData = {
                            type: "text-delta",
                            id: messageId,
                            delta: data.delta || data.textDelta || "",
                            textDelta: data.textDelta,
                          };
                        }

                        /**
                         * FINISH EVENT HANDLING:
                         * 
                         * The Deno backend sends a finish event but NOT a text-end event.
                         * The AI SDK requires text-end before finish to properly finalize the message.
                         * 
                         * We auto-emit text-end if we have an active message (hasStartedText = true),
                         * ensuring the SDK receives: ... → text-delta → text-end → finish
                         * 
                         * UI IMPACT:
                         * - text-end: UI finalizes the message (stops spinner, makes message immutable)
                         * - finish: UI displays completion status and token usage statistics
                         * 
                         * After finish, we close the stream to signal completion to the SDK.
                         */
                        if (data.type === "finish") {
                          // Emit text-end for any active message before finish
                          if (hasStartedText && currentMessageId) {
                            validateAndEnqueue(controller, {
                              type: "text-end",
                              id: currentMessageId,
                            }, "225");
                            hasStartedText = false;
                            currentMessageId = null;
                          }
                          
                          // Now emit the finish event with usage statistics
                          validateAndEnqueue(controller, {
                            type: "finish",
                            finishReason: data.finishReason || "stop",
                            usage: data.usage || {
                              inputTokens: 0,
                              outputTokens: 0,
                              totalTokens: 0,
                            },
                          }, "232");

                          controller.close();
                          return;
                        } else {
                          // Log tool-call structure before validation/enqueue
                          if (data.type === "tool-call") {
                            console.log(`[LINE 382][providers-deno.ts] Tool-call before validation - data: ${JSON.stringify(data)}, normalizedData: ${JSON.stringify(normalizedData)}`);
                            // Normalize tool-call: ensure args field exists (use input if args missing)
                            if (data.type === "tool-call" && normalizedData && typeof normalizedData === "object") {
                              const toolCallData = normalizedData as any;
                              if (toolCallData.args === undefined && toolCallData.input !== undefined) {
                                console.log(`[LINE 382][providers-deno.ts] Tool-call missing args, using input field`);
                                normalizedData = {
                                  ...toolCallData,
                                  args: toolCallData.input,
                                };
                              } else if (toolCallData.args === undefined && toolCallData.input === undefined) {
                                console.log(`[LINE 382][providers-deno.ts] Tool-call missing both args and input, using empty object`);
                                normalizedData = {
                                  ...toolCallData,
                                  args: {},
                                };
                              }
                            }
                          }
                          // Validate and enqueue other stream parts (text-delta, tool-call, etc.)
                          validateAndEnqueue(controller, normalizedData, "242");
                        }
                      } catch (parseError) {
                        console.warn(
                          "[providers-deno.ts][245] Failed to parse SSE line:",
                          line,
                          parseError
                        );
                      }
                    }
                  }
                }

                /**
                 * REMAINING BUFFER PROCESSING:
                 * 
                 * After the stream completes, there may be data left in the buffer
                 * (the last chunk might be incomplete). We process it here with the
                 * same logic as the main loop to ensure no events are missed.
                 */
                if (buffer.trim()) {
                  
                  const finalLines = buffer.split("\n\n");
                  for (const line of finalLines) {
                    if (line.trim() && line.startsWith("data: ")) {
                      try {
                        const rawData = line.slice(6);
                        console.log("[providers-deno.ts][235] Parsing remaining buffer line:", rawData.substring(0, 200));
                        const data = JSON.parse(rawData);
                        
                        // Log parsed data, especially tool-call structures
                        if (data.type === "tool-call") {
                          console.log(`[LINE 435][providers-deno.ts] Parsed tool-call from buffer - args: ${JSON.stringify(data.args)}, input: ${JSON.stringify(data.input)}, hasArgs: ${data.args !== undefined}, hasInput: ${data.input !== undefined}`);
                        }

                        // Skip artifact-specific chunks (they're handled separately by artifact system)
                        if (data.type && data.type.startsWith("data-")) {
                          // These are artifact chunks (data-textDelta, data-codeDelta, data-finish, etc.)
                          // They're not part of the AI SDK stream schema, so skip them
                          continue;
                        }

                        // Normalize data format for validation
                        let normalizedData: unknown = data;

                        // Handle text-delta: normalize textDelta to delta and emit text-start if needed
                        if (data.type === "text-delta") {
                          const messageId = data.id || "default";
                          
                          // If this is a new message ID, emit text-start first
                          if (currentMessageId !== messageId || !hasStartedText) {
                            // Emit text-start for the new message
                            
                            validateAndEnqueue(controller, {
                              type: "text-start",
                              id: messageId,
                            }, "251");
                            
                            currentMessageId = messageId;
                            hasStartedText = true;
                          }
                          
                          normalizedData = {
                            type: "text-delta",
                            id: messageId,
                            delta: data.delta || data.textDelta || "",
                            textDelta: data.textDelta,
                          };
                        }

                        // Handle finish: emit text-end before finish if we have an active message
                        if (data.type === "finish") {
                          // Emit text-end for any active message before finish
                          if (hasStartedText && currentMessageId) {
                            validateAndEnqueue(controller, {
                              type: "text-end",
                              id: currentMessageId,
                            }, "270");
                            hasStartedText = false;
                            currentMessageId = null;
                          }
                          
                          // Now emit the finish event
                          validateAndEnqueue(controller, {
                            type: "finish",
                            finishReason: data.finishReason || "stop",
                            usage: data.usage || {
                              inputTokens: 0,
                              outputTokens: 0,
                              totalTokens: 0,
                            },
                          }, "277");

                          controller.close();
                          return;
                        } else {
                          // Log tool-call structure before validation/enqueue
                          if (data.type === "tool-call") {
                            console.log(`[LINE 474][providers-deno.ts] Tool-call before validation (buffer) - data: ${JSON.stringify(data)}, normalizedData: ${JSON.stringify(normalizedData)}`);
                            // Normalize tool-call: ensure args field exists (use input if args missing)
                            if (data.type === "tool-call" && normalizedData && typeof normalizedData === "object") {
                              const toolCallData = normalizedData as any;
                              if (toolCallData.args === undefined && toolCallData.input !== undefined) {
                                console.log(`[LINE 474][providers-deno.ts] Tool-call missing args, using input field`);
                                normalizedData = {
                                  ...toolCallData,
                                  args: toolCallData.input,
                                };
                              } else if (toolCallData.args === undefined && toolCallData.input === undefined) {
                                console.log(`[LINE 474][providers-deno.ts] Tool-call missing both args and input, using empty object`);
                                normalizedData = {
                                  ...toolCallData,
                                  args: {},
                                };
                              }
                            }
                          }
                          // Validate and enqueue other stream parts (text-delta, etc.)
                          validateAndEnqueue(controller, normalizedData, "287");
                        }
                      } catch (parseError) {
                        console.warn("[providers-deno.ts][290] Failed to parse remaining buffer line:", line, parseError);
                      }
                    }
                  }
                }

                /**
                 * CLEANUP: Emit text-end if stream ended without finish event
                 * 
                 * Edge case: If the stream closes unexpectedly without a finish event,
                 * we still need to emit text-end to properly close any active message.
                 * This ensures the UI doesn't leave messages in an incomplete state.
                 */
                if (hasStartedText && currentMessageId) {
                  
                  validateAndEnqueue(controller, {
                    type: "text-end",
                    id: currentMessageId,
                  }, "300");
                }

                
                controller.close();
              } catch (error) {
                console.error(`[LINE 501][providers-deno.ts] Error in stream reading:`, error instanceof Error ? error.message : String(error), `error:`, error);
                controller.error(error);
              } finally {
                try {
                  
                  await reader.cancel();
                } catch (cancelError) {
                  console.log("[providers-deno.ts][277] Reader cancel ignored (already closed):", cancelError);
                }
                reader.releaseLock();
                
              }
            } catch (error) {
              console.error(`[LINE 514][providers-deno.ts] Error in stream start:`, error instanceof Error ? error.message : String(error), `error:`, error);
              controller.error(error);
            }
          },
        });

        
        return {
          stream,
          rawCall: { rawPrompt: null, rawSettings: {} },
        };
      } catch (error) {
        console.error(
          `[LINE 526][providers-deno.ts] Error in doStream:`,
          error instanceof Error ? error.message : String(error),
          `error:`,
          error
        );
        throw error;
      }
    },
    async doGenerate(options: any) {
      try {
        const response = await fetch(`${DENO_BACKEND_URL}/api/chat/generate`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            providerModelId,
            ...options,
          }),
        });

        if (!response.ok) {
          const errorText = await response.text().catch(() => response.statusText);
          throw new Error(
            `[providers-deno.ts] Deno backend error: ${response.status} ${errorText}`
          );
        }

        const result = await response.json();

        return {
          rawCall: { rawPrompt: null, rawSettings: {} },
          finishReason: result.finishReason || "stop",
          usage: result.usage || {
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
          },
          content: result.content || [],
          warnings: result.warnings || [],
        };
      } catch (error) {
        console.error(
          `[LINE 567][providers-deno.ts] Error in doGenerate:`,
          error instanceof Error ? error.message : String(error),
          `error:`,
          error
        );
        throw error;
      }
    },
  } as unknown as LanguageModel;
}