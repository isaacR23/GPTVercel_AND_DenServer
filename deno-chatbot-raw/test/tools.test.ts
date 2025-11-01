// The goal here is to capture all the incmoing elements of open ai and registeres the exist
// that is the sole purpose of this test
// Read logs.txt for more information

import { generate_id } from "../src/utils/generete_id.ts";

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


  // Files from assistant and user are at logs.txt
  Deno.test({ name: "Simulate conversion to openai format", ignore: true }, async (t) => { 

    t.step("Emulate call from the user", () => {
        
    })
    t.step("Emulate call from the assistant", () => { 

    })



  })