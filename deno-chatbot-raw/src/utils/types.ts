import { z } from "@zod/zod";

// ============================================================================
// Request Schemas
// ============================================================================

// Content part schemas (for multimodal content)
const textContentPartSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});

const imageContentPartSchema = z.object({
  type: z.literal("image"),
  image: z.string().url(),
});

const contentPartSchema = z.union([textContentPartSchema, imageContentPartSchema]);

// Message schema
const messageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  content: z.union([
    z.string(),
    z.array(contentPartSchema),
  ]),
});

// Tool schema
const toolSchema = z.record(
  z.string(),
  z.object({
    description: z.string().optional(),
    parameters: z.record(z.string(), z.unknown()).optional(),
  })
);

// POST /stream and /generate Request Schema
export const chatRequestSchema = z.object({
  providerModelId: z.string(),
  messages: z.array(messageSchema).optional(),
  system: z.string().optional(),
  tools: toolSchema.optional(),
  maxTokens: z.number().positive().optional(),
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  stopSequences: z.array(z.string()).optional(),
  prompt: z.union([
    z.string(),
    z.array(z.object({ role: z.string(), content: z.string() })),
  ]).optional(),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

// ============================================================================
// Response Schemas
// ============================================================================

// Usage Schema
export const usageSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  totalTokens: z.number(),
});

export type Usage = z.infer<typeof usageSchema>;

// SSE Chunk Schemas (for streaming)
// Text delta chunk
const textDeltaChunkSchema = z.object({
  type: z.literal("text-delta"),
  id: z.string().optional(),
  delta: z.string().optional(),
  textDelta: z.string().optional(),
});

// Tool call chunk
const toolCallChunkSchema = z.object({
  type: z.literal("tool-call"),
  toolCallId: z.string().optional(),
  toolName: z.string().optional(),
  args: z.unknown().optional(),
  input: z.unknown().optional(),
  result: z.unknown().optional(),
});

// Finish chunk
const finishChunkSchema = z.object({
  type: z.literal("finish"),
  finishReason: z.enum(["stop", "length", "tool-calls", "content-filter"]).optional(),
  usage: usageSchema.optional(),
});

// Error chunk
const errorChunkSchema = z.object({
  type: z.literal("error"),
  error: z.string(),
});

// Artifact event chunks
const dataKindChunkSchema = z.object({
  type: z.literal("data-kind"),
  data: z.enum(["text", "code"]),
});

const dataIdChunkSchema = z.object({
  type: z.literal("data-id"),
  data: z.string(),
});

const dataTitleChunkSchema = z.object({
  type: z.literal("data-title"),
  data: z.string(),
});

const dataClearChunkSchema = z.object({
  type: z.literal("data-clear"),
  data: z.null(),
});

const dataTextDeltaChunkSchema = z.object({
  type: z.literal("data-textDelta"),
  data: z.string(),
});

const dataCodeDeltaChunkSchema = z.object({
  type: z.literal("data-codeDelta"),
  data: z.string(),
});

const dataFinishChunkSchema = z.object({
  type: z.literal("data-finish"),
  data: z.null(),
});

export const sseChunkSchema = z.union([
  textDeltaChunkSchema,
  toolCallChunkSchema,
  finishChunkSchema,
  errorChunkSchema,
  dataKindChunkSchema,
  dataIdChunkSchema,
  dataTitleChunkSchema,
  dataClearChunkSchema,
  dataTextDeltaChunkSchema,
  dataCodeDeltaChunkSchema,
  dataFinishChunkSchema,
]);

export type SSEChunk = z.infer<typeof sseChunkSchema>;

// Artifact types
export type ArtifactKind = "text" | "code" | "sheet";

// POST /generate Response Schema
export const generateResponseSchema = z.object({
  finishReason: z.enum(["stop", "length", "tool-calls", "content-filter"]),
  usage: usageSchema,
  content: z.array(
    z.object({
      type: z.string(),
      text: z.string(),
    })
  ),
  warnings: z.array(z.string()).optional(),
});

export type GenerateResponse = z.infer<typeof generateResponseSchema>;

// ============================================================================
// Error Response Schemas
// ============================================================================

export const errorResponseSchema = z.object({
  error: z.string(),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

// GET /:chatId/stream error response
export const streamErrorResponseSchema = z.object({
  status: z.literal("error"),
  message: z.string(),
});

export type StreamErrorResponse = z.infer<typeof streamErrorResponseSchema>;

