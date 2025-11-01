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

  // Helper function to extract text from potentially JSON-stringified content
  function extractTextFromContent(text: string): string {
    if (!text || typeof text !== "string") {
      return text;
    }
    
    // Try to parse as JSON - it might be JSON-stringified content
    try {
      const parsed = JSON.parse(text);
      
      // If it's an object with parts array (AI SDK format)
      if (parsed && typeof parsed === "object" && Array.isArray(parsed.parts)) {
        const textParts = parsed.parts
          .filter((p: any) => p.type === "text" && p.text)
          .map((p: any) => p.text)
          .join(" ");
        if (textParts) {
          return textParts;
        }
      }
      
      // If it's an object with a direct text property
      if (parsed && typeof parsed === "object" && parsed.text && typeof parsed.text === "string") {
        return parsed.text;
      }
    } catch (e) {
      // Not JSON, use as-is
    }
    
    return text;
  }

  

  // Add system message if provided
  if (options.system) {
    messages.push({ role: "system", content: options.system });
  }

  // Handle messages array
  if (options.messages) {
    for (const msg of options.messages) {
      const role = msg.role === "assistant" ? "assistant" : msg.role === "system" ? "system" : msg.role === "tool" ? "tool" : "user";
      
      // Handle tool role messages (convert tool-result to OpenAI format)
      if (role === "tool") {
        let toolCallId: string | undefined;
        let toolContent: string = "";
        
        if (Array.isArray(msg.content)) {
          // Extract tool-call-id and result from tool-result content items
          for (const part of msg.content) {
            if (part.type === "tool-result" && (part as any).toolCallId) {
              toolCallId = (part as any).toolCallId;
              // Convert result to string
              if ((part as any).result !== undefined) {
                toolContent = typeof (part as any).result === "string" 
                  ? (part as any).result 
                  : JSON.stringify((part as any).result);
              } else if ((part as any).output !== undefined) {
                toolContent = typeof (part as any).output === "string"
                  ? (part as any).output
                  : JSON.stringify((part as any).output);
              }
            }
          }
        } else if (typeof msg.content === "string") {
          toolContent = msg.content;
        }
        
        if (toolCallId) {
          messages.push({
            role: "tool",
            content: toolContent,
            tool_call_id: toolCallId,
          } as any);
        }
        continue;
      }
      
      // Handle assistant messages (extract tool-calls from content array)
      if (role === "assistant") {
        let textContent: string = "";
        const toolCalls: Array<{
          id: string;
          type: string;
          function: {
            name: string;
            arguments: string;
          };
        }> = [];
        
        if (Array.isArray(msg.content)) {
          for (const part of msg.content) {
            if (part.type === "text" && part.text) {
              textContent += part.text;
            } else if (part.type === "tool-call") {
              const toolCall = part as any;
              
              // Ensure args field exists - use input if args is missing, or empty object if both are missing
              let toolArgs = toolCall.args !== undefined ? toolCall.args : (toolCall.input !== undefined ? toolCall.input : {});
              
              // Validate that args is an object (not undefined/null)
              if (toolArgs === null || toolArgs === undefined) {
                toolArgs = {};
              }
              
              toolCalls.push({
                id: toolCall.toolCallId || generate_id(),
                type: "function",
                function: {
                  name: toolCall.toolName || "",
                  arguments: JSON.stringify(toolArgs),
                },
              });
            }
          }
        } else if (typeof msg.content === "string") {
          textContent = msg.content;
        }
        
        const assistantMsg: any = {
          role: "assistant",
        };
        
        if (toolCalls.length > 0) {
          assistantMsg.tool_calls = toolCalls;
        }
        if (textContent || toolCalls.length === 0) {
          assistantMsg.content = textContent || null;
        }
        
        messages.push(assistantMsg);
        continue;
      }
      
      // Handle user/system messages (convert content array to string)
      let content = msg.content;
      

      if (Array.isArray(content)) {
        // Convert content array to string, handling images
        const textParts: string[] = [];
        const imageParts: Array<{ type: string; image_url: { url: string } }> = [];
        

        
        for (const part of content) {
          if (part.type === "text" && part.text) {
            
            textParts.push(extractTextFromContent(part.text));
          } else if (part.type === "image" && typeof (part as any).image === "string") {
            imageParts.push({
              type: "image_url",
              image_url: { url: (part as any).image },
            });
          }
        }
        
        // If we have images, keep array format; otherwise use string
        if (imageParts.length > 0) {
          content = [
            ...(textParts.length > 0 ? [{ type: "text", text: textParts.join(" ") }] : []),
            ...imageParts,
          ];
        } else {
          content = textParts.join(" ") || "";
        }
      }

      messages.push({
        role,
        content,
      });
    }
  }

  

  // Handle prompt as alternative to messages
  if (options.prompt && !options.messages) {
    console.log("[DEBUG][openai.ts] Processing prompt:", typeof options.prompt, JSON.stringify(options.prompt, null, 2).substring(0, 300));
    if (typeof options.prompt === "string") {
      messages.push({ role: "user", content: options.prompt });
    } else if (Array.isArray(options.prompt)) {
      for (const p of options.prompt) {
        const role = p.role === "assistant" ? "assistant" : p.role === "system" ? "system" : p.role === "tool" ? "tool" : "user";
        
        // Handle tool role messages
        if (role === "tool") {
          let toolCallId: string | undefined;
          let toolContent: string = "";
          
          if (Array.isArray(p.content)) {
            for (const part of p.content) {
              if ((part as any).type === "tool-result" && (part as any).toolCallId) {
                toolCallId = (part as any).toolCallId;
                if ((part as any).result !== undefined) {
                  toolContent = typeof (part as any).result === "string" 
                    ? (part as any).result 
                    : JSON.stringify((part as any).result);
                } else if ((part as any).output !== undefined) {
                  toolContent = typeof (part as any).output === "string"
                    ? (part as any).output
                    : JSON.stringify((part as any).output);
                }
              }
            }
          } else if (typeof p.content === "string") {
            toolContent = p.content;
          }
          
          if (toolCallId) {
            messages.push({
              role: "tool",
              content: toolContent,
              tool_call_id: toolCallId,
            } as any);
          }
          continue;
        }
        
        // Handle assistant messages
        if (role === "assistant") {
          let textContent: string = "";
          const toolCalls: Array<{
            id: string;
            type: string;
            function: {
              name: string;
              arguments: string;
            };
          }> = [];
          
          
          if (Array.isArray(p.content)) {
            for (const part of p.content) {
              if ((part as any).type === "text" && (part as any).text) {
                
                textContent += extractTextFromContent((part as any).text);
              } else if ((part as any).type === "tool-call") {
                const toolCall = part as any;
                
                // Ensure args field exists - use input if args is missing, or empty object if both are missing
                let toolArgs = toolCall.args !== undefined ? toolCall.args : (toolCall.input !== undefined ? toolCall.input : {});
                
                // Validate that args is an object (not undefined/null)
                if (toolArgs === null || toolArgs === undefined) {
                  toolArgs = {};
                }
                
                toolCalls.push({
                  id: toolCall.toolCallId || generate_id(),
                  type: "function",
                  function: {
                    name: toolCall.toolName || "",
                    arguments: JSON.stringify(toolArgs),
                  },
                });
              }
            }
          } else if (typeof p.content === "string") {
            textContent = p.content;
          }
          
          const assistantMsg: any = {
            role: "assistant",
          };
          
          if (toolCalls.length > 0) {
            assistantMsg.tool_calls = toolCalls;
          }
          if (textContent || toolCalls.length === 0) {
            assistantMsg.content = textContent || null;
          }
          
          messages.push(assistantMsg);
          continue;
        }
        
        // Handle user/system messages
        let content = p.content;
        
        if (Array.isArray(content)) {
          const textParts: string[] = [];
          const imageParts: Array<{ type: string; image_url: { url: string } }> = [];
          
          for (const part of content) {
            if ((part as any).type === "text" && (part as any).text) {
              
              textParts.push(extractTextFromContent((part as any).text));
            } else if ((part as any).type === "image" && typeof (part as any).image === "string") {
              imageParts.push({
                type: "image_url",
                image_url: { url: (part as any).image },
              });
            }
          }
          
          if (imageParts.length > 0) {
            
            // @ts-ignore
            content = [
              ...(textParts.length > 0 ? [{ type: "text", text: textParts.join(" ") }] : []),
              ...imageParts,
            ];
          } else {
            content = textParts.join(" ") || "";
          }
        }
        
        messages.push({
          role,
          content,
        });
      }
    } else if (typeof options.prompt === "object" && options.prompt !== null) {
      // Handle case where prompt might be an object with content
      const promptObj = options.prompt as any;
      if (promptObj.content) {
        messages.push({ 
          role: promptObj.role || "user", 
          content: promptObj.content 
        });
      } else if (promptObj.text) {
        messages.push({ 
          role: promptObj.role || "user", 
          content: promptObj.text 
        });
      } else {
        // Fallback: convert object to string
        messages.push({ 
          role: "user", 
          content: JSON.stringify(promptObj) 
        });
      }
    }
  }

  // Add this helper function before convertToOpenAIFormat
  function normalizeSchema(schema: Record<string, unknown>): Record<string, unknown> {
    
    // If schema has anyOf or oneOf, merge them into a single object schema
    if (schema.anyOf && Array.isArray(schema.anyOf)) {
      const merged: Record<string, unknown> = {
        type: "object",
        properties: {} as Record<string, unknown>,
        required: [] as string[],
      };
      
      // Collect all properties from all alternatives
      for (const alt of schema.anyOf) {
        if (typeof alt === "object" && alt !== null && alt.type === "object") {
          if (alt.properties && typeof alt.properties === "object") {
            Object.assign(merged.properties as Record<string, unknown>, alt.properties);
          }
          // Merge required arrays (union of all required fields)
          if (Array.isArray(alt.required)) {
            const existingRequired = merged.required as string[];
            for (const req of alt.required) {
              if (!existingRequired.includes(req)) {
                existingRequired.push(req);
              }
            }
          }
        }
      }
      
      // If we have multiple required arrays, make properties optional (since we can't enforce OR logic)
      // This is a simplification - the model will need to provide at least one option
      const allRequired = merged.required as string[];
      if (allRequired.length > 0) {
        // For getWeather case: we have either (lat,lon) OR (city)
        // Make all optional so model can choose
        merged.required = [];
      }
      
      return merged;
    }
    
    // If schema already has type: object, ensure it's properly formatted
    if (schema.type === "object") {
      return schema;
    }
    
    // Default: wrap in object schema
    return {
      type: "object",
      properties: schema.properties || {},
      required: schema.required || [],
    };
  }

  // Convert tools format
  let tools: Array<{ type: string; function: { name: string; description?: string; parameters?: Record<string, unknown> } }> | undefined;
  if (options.tools) {
    tools = Object.entries(options.tools).map(([name, tool]) => {
      let parameters = tool.parameters || {};
      
      // Normalize schema if it has anyOf/oneOf
      if (parameters && typeof parameters === "object" && !Array.isArray(parameters)) {
        
        parameters = normalizeSchema(parameters as Record<string, unknown>);
        
      }
      
      return {
        type: "function",
        function: {
          name,
          description: tool.description,
          parameters,
        },
      };
    });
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

  console.log("[DEBUG][openai.ts] Final OpenAI request:", {
    model: requestBody.model,
    messageCount: requestBody.messages?.length || 0,
    messages: requestBody.messages?.map(m => ({
      role: m.role,
      contentPreview: typeof m.content === "string" ? m.content.substring(0, 100) : "non-string content"
    })),
    toolCount: requestBody.tools?.length || 0,
    toolNames: requestBody.tools?.map(t => t.function.name) || []
  });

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
  
  // Accumulate tool calls by toolCallId
  const toolCallsAccumulator = new Map<string, {
    id: string;
    name: string;
    arguments: string;
  }>();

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
            // Emit accumulated tool calls before finish event
            for (const [_toolCallId, accumulator] of toolCallsAccumulator.entries()) {
              if (accumulator.name && accumulator.arguments.trim()) {
                try {
                  const args = JSON.parse(accumulator.arguments.trim());
                  yield {
                    type: "tool-call",
                    toolCallId: accumulator.id,
                    toolName: accumulator.name,
                    args,
                    input: args,
                  };
                } catch (parseError) {
                  console.warn(`[LINE 203][openai.ts] Failed to parse tool call arguments for ${accumulator.name}:`, parseError);
                  // Emit with empty args if parsing fails
                  yield {
                    type: "tool-call",
                    toolCallId: accumulator.id,
                    toolName: accumulator.name,
                    args: {},
                    input: {},
                  };
                }
              }
            }
            toolCallsAccumulator.clear();
            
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

            // Handle tool calls - accumulate arguments across chunks
            if (choice.delta?.tool_calls) {
              
              for (const toolCall of choice.delta.tool_calls) {
                const toolCallId = toolCall.id;
                const toolCallIndex = toolCall.index;
                
                // Find accumulator: by id if available, otherwise by index
                let accumulator: { id: string; name: string; arguments: string } | undefined;
                
                if (toolCallId) {
                  // Initialize accumulator if we have an id
                  if (!toolCallsAccumulator.has(toolCallId)) {
                    toolCallsAccumulator.set(toolCallId, {
                      id: toolCallId,
                      name: toolCall.function?.name || "",
                      arguments: "",
                    });
                    
                  }
                  accumulator = toolCallsAccumulator.get(toolCallId);
                } else if (toolCallIndex !== undefined && toolCallIndex !== null) {
                  // No id, but we have index - find accumulator by index order
                  const accumulators = Array.from(toolCallsAccumulator.values());
                  if (accumulators[toolCallIndex]) {
                    accumulator = accumulators[toolCallIndex];
                  }
                }
                
                if (accumulator && toolCall.function) {
                  // Update name if provided
                  if (toolCall.function.name) {
                    accumulator.name = toolCall.function.name;
                  }
                  
                  // Accumulate arguments as string (partial JSON chunks)
                  if (toolCall.function.arguments && typeof toolCall.function.arguments === "string") {
                    accumulator.arguments += toolCall.function.arguments;
                    
                  }
                }
              }
            }

            // Handle finish reason
            if (choice.finish_reason) {
              const newFinishReason = choice.finish_reason === "length" ? "length" :
                            choice.finish_reason === "tool_calls" ? "tool-calls" :
                            choice.finish_reason === "content_filter" ? "content-filter" :
                            choice.finish_reason === "stop" ? "stop" : "stop";
              
              
              
              // If finish reason is "tool_calls", emit accumulated tool calls immediately
              if (newFinishReason === "tool-calls" && toolCallsAccumulator.size > 0) {
                
                for (const [_toolCallId, accumulator] of toolCallsAccumulator.entries()) {
                  
                  if (accumulator.name && accumulator.arguments.trim()) {
                    try {
                      const args = JSON.parse(accumulator.arguments.trim());
                      yield {
                        type: "tool-call",
                        toolCallId: accumulator.id,
                        toolName: accumulator.name,
                        args,
                        // Do NOT include input field - only args should be sent
                        // The input field causes issues when tool-calls come back in conversation history
                      };
                    } catch (parseError) {
                      console.warn(`[LINE 281][openai.ts] Failed to parse tool call arguments for ${accumulator.name}:`, parseError);
                      // Emit with empty args if parsing fails
                      yield {
                        type: "tool-call",
                        toolCallId: accumulator.id,
                        toolName: accumulator.name,
                        args: {},
                        // Do NOT include input field
                      };
                    }
                  }
                }
                toolCallsAccumulator.clear();
              }
              
              finishReason = newFinishReason;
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

    // Emit any remaining accumulated tool calls before finish event
    if (toolCallsAccumulator.size > 0) {
      for (const [_toolCallId, accumulator] of toolCallsAccumulator.entries()) {
        if (accumulator.name && accumulator.arguments.trim()) {
          try {
            const args = JSON.parse(accumulator.arguments.trim());
            yield {
              type: "tool-call",
              toolCallId: accumulator.id,
              toolName: accumulator.name,
              args,
              input: args,
            };
          } catch (parseError) {
            console.warn(`[LINE 354][openai.ts] Failed to parse tool call arguments for ${accumulator.name}:`, parseError);
            // Emit with empty args if parsing fails
            yield {
              type: "tool-call",
              toolCallId: accumulator.id,
              toolName: accumulator.name,
              args: {},
              input: {},
            };
          }
        }
      }
      toolCallsAccumulator.clear();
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

