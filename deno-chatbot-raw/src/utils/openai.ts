import { generate_id } from "./generete_id.ts";

const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";

/**
 * Maps provider model IDs to OpenAI model names
 */
export function mapProviderModelToOpenAI(providerModelId: string): string {
  // Map xAI model IDs to OpenAI equivalents
  if (providerModelId.includes("grok-2-vision")) {
    return "gpt-4o";
  }
  if (providerModelId.includes("grok-3-mini")) {
    return "gpt-4o-mini";
  }
  if (providerModelId.includes("grok-2")) {
    return "gpt-4o";
  }
  
  // Default fallback
  return "gpt-4o";
}

/**
 * Converts LanguageModel options to OpenAI API format
 */
export function convertToOpenAIFormat(options: {
  messages?: Array<{
    role: string;
    content: string | Array<{ type: string; text?: string; image?: string }>;
  }>;
  system?: string;
  tools?: Record<string, {
    description?: string;
    parameters?: Record<string, unknown>;
  }>;
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  prompt?: string | Array<{ role: string; content: string }>;
}): {
  model: string;
  messages: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }>;
  tools?: Array<{ type: string; function: { name: string; description?: string; parameters?: Record<string, unknown> } }>;
  max_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop?: string[];
  stream?: boolean;
} {
  const messages: Array<{ role: string; content: string | Array<{ type: string; text?: string; image_url?: { url: string } }> }> = [];

  // Add system message if provided
  if (options.system) {
    messages.push({ role: "system", content: options.system });
  }

  // Handle messages array
  if (options.messages) {
    for (const msg of options.messages) {
      let content = msg.content;
      
      // Convert content format if needed
      if (Array.isArray(content)) {
        content = content.map((part) => {
          if (part.type === "image" && typeof part.image === "string") {
            return {
              type: "image_url",
              image_url: { url: part.image },
            };
          }
          if (part.type === "text" && part.text) {
            return { type: "text", text: part.text };
          }
          return part;
        });
      }

      messages.push({
        role: msg.role === "assistant" ? "assistant" : msg.role === "system" ? "system" : "user",
        content,
      });
    }
  }

  // Handle prompt as alternative to messages
  if (options.prompt && !options.messages) {
    if (typeof options.prompt === "string") {
      messages.push({ role: "user", content: options.prompt });
    } else if (Array.isArray(options.prompt)) {
      for (const p of options.prompt) {
        messages.push({
          role: p.role === "assistant" ? "assistant" : p.role === "system" ? "system" : "user",
          content: p.content,
        });
      }
    }
  }

  // Convert tools format
  let tools: Array<{ type: string; function: { name: string; description?: string; parameters?: Record<string, unknown> } }> | undefined;
  if (options.tools) {
    tools = Object.entries(options.tools).map(([name, tool]) => ({
      type: "function",
      function: {
        name,
        description: tool.description,
        parameters: tool.parameters || {},
      },
    }));
  }

  return {
    model: "", // Will be set by caller
    messages,
    tools: tools && tools.length > 0 ? tools : undefined,
    max_tokens: options.maxTokens,
    temperature: options.temperature,
    top_p: options.topP,
    stop: options.stopSequences && options.stopSequences.length > 0 ? options.stopSequences : undefined,
  };
}

/**
 * Streams OpenAI response and converts to SSE format
 */
export async function* streamOpenAIResponse(
  model: string,
  openAIOptions: ReturnType<typeof convertToOpenAIFormat>
): AsyncGenerator<{
  type: string;
  id?: string;
  delta?: string;
  textDelta?: string;
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  input?: unknown;
  result?: unknown;
  finishReason?: string;
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
}> {
  if (!OPENAI_API_KEY) {
    throw new Error("[LINE 139][openai.ts] OPENAI_API_KEY environment variable is not set");
  }

  const messageId = generate_id();
  const requestBody = {
    ...openAIOptions,
    model,
    stream: true,
  };

  const response = await fetch(OPENAI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`[LINE 159][openai.ts] OpenAI API error: ${response.status} ${errorText}`);
  }

  if (!response.body) {
    throw new Error("[LINE 164][openai.ts] No response body from OpenAI API");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usage: { inputTokens: number; outputTokens: number; totalTokens: number } | undefined;
  let finishReason: string | undefined;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          const dataStr = line.slice(6).trim();
          
          if (dataStr === "[DONE]") {
            // Stream is complete - always send finish event
            yield {
              type: "finish",
              finishReason: finishReason || "stop",
              usage: usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            };
            return;
          }

          try {
            const data = JSON.parse(dataStr);
            const choice = data.choices?.[0];

            if (!choice) {
              // Check for usage at root level (OpenAI sends it separately)
              if (data.usage) {
                usage = {
                  inputTokens: data.usage.prompt_tokens || 0,
                  outputTokens: data.usage.completion_tokens || 0,
                  totalTokens: data.usage.total_tokens || 0,
                };
              }
              continue;
            }

            // Handle delta content (text chunks)
            if (choice.delta?.content) {
              yield {
                type: "text-delta",
                id: messageId,
                delta: choice.delta.content,
                textDelta: choice.delta.content,
              };
            }

            // Handle tool calls
            if (choice.delta?.tool_calls) {
              for (const toolCall of choice.delta.tool_calls) {
                if (toolCall.id && toolCall.function) {
                  // Tool call - OpenAI streams partial arguments, so we accumulate them
                  // For minimal implementation, we'll emit when name is available
                  if (toolCall.function.name) {
                    let args = {};
                    let input = {};
                    if (toolCall.function.arguments) {
                      try {
                        args = JSON.parse(toolCall.function.arguments);
                        input = args;
                      } catch {
                        // Partial JSON, ignore for now (minimal implementation)
                      }
                    }
                    yield {
                      type: "tool-call",
                      toolCallId: toolCall.id,
                      toolName: toolCall.function.name,
                      args,
                      input,
                    };
                  }
                }
              }
            }

            // Handle finish reason
            if (choice.finish_reason) {
              finishReason = choice.finish_reason === "length" ? "length" :
                            choice.finish_reason === "tool_calls" ? "tool-calls" :
                            choice.finish_reason === "content_filter" ? "content-filter" :
                            choice.finish_reason === "stop" ? "stop" : "stop";
            }

            // Handle usage (can be in data or choice)
            if (data.usage) {
              usage = {
                inputTokens: data.usage.prompt_tokens || 0,
                outputTokens: data.usage.completion_tokens || 0,
                totalTokens: data.usage.total_tokens || 0,
              };
            }
          } catch (parseError) {
            console.warn("[LINE 238][openai.ts] Failed to parse SSE line:", line, parseError);
          }
        }
      }
    }

    // Send finish event if we have the data
    if (finishReason || usage) {
      yield {
        type: "finish",
        finishReason: finishReason || "stop",
        usage: usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      };
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Non-streaming OpenAI response
 */
export async function generateOpenAIResponse(
  model: string,
  openAIOptions: ReturnType<typeof convertToOpenAIFormat>
): Promise<{
  finishReason: string;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number };
  content: Array<{ type: string; text: string }>;
  warnings?: string[];
}> {
  if (!OPENAI_API_KEY) {
    throw new Error("[LINE 279][openai.ts] OPENAI_API_KEY environment variable is not set");
  }

  const requestBody = {
    ...openAIOptions,
    model,
    stream: false,
  };

  const response = await fetch(OPENAI_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${OPENAI_API_KEY}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`[LINE 298][openai.ts] OpenAI API error: ${response.status} ${errorText}`);
  }

  const result = await response.json();
  const choice = result.choices?.[0];

  if (!choice) {
    throw new Error("[LINE 305][openai.ts] No choice in OpenAI response");
  }

  const finishReason = choice.finish_reason === "length" ? "length" :
                      choice.finish_reason === "tool_calls" ? "tool-calls" :
                      choice.finish_reason === "content_filter" ? "content-filter" :
                      choice.finish_reason === "stop" ? "stop" : "stop";

  const usage = result.usage ? {
    inputTokens: result.usage.prompt_tokens || 0,
    outputTokens: result.usage.completion_tokens || 0,
    totalTokens: result.usage.total_tokens || 0,
  } : { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

  const content: Array<{ type: string; text: string }> = [];
  
  if (choice.message?.content) {
    content.push({
      type: "text",
      text: choice.message.content,
    });
  }

  return {
    finishReason,
    usage,
    content,
    warnings: [],
  };
}

