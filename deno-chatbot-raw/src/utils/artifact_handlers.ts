import { generate_id } from "./generete_id.ts";
import type { ArtifactKind } from "./types.ts";
import { mapProviderModelToOpenAI, convertToOpenAIFormat } from "./openai.ts";

const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
const OPENAI_API_URL = "https://api.openai.com/v1/chat/completions";

/**
 * System prompt for text artifact generation
 */
const TEXT_ARTIFACT_SYSTEM_PROMPT = 
  "You are a skilled writer. Write about the given topic. Markdown is supported. Use headings wherever appropriate. Be clear, concise, and engaging.";

/**
 * System prompt for code artifact generation
 */
const CODE_ARTIFACT_SYSTEM_PROMPT = 
  "You are a skilled programmer. Generate clean, well-commented code. Use proper syntax and best practices. Include necessary imports and dependencies. Provide complete, executable code when possible.";

/**
 * System prompt for sheet artifact generation
 */
const SHEET_ARTIFACT_SYSTEM_PROMPT = 
  "You are a data analyst. Create structured data in CSV format with appropriate headers and sample data. Make the data realistic and relevant to the topic. Include at least 10-20 rows of data.";

/**
 * Generates text artifact content by streaming from OpenAI
 * Yields incremental text chunks for real-time display
 */
export async function* generateTextArtifact(
  title: string,
  model: string = "gpt-4o"
): AsyncGenerator<{
  type: string;
  data: string | null;
}, void, unknown> {
  if (!OPENAI_API_KEY) {
    throw new Error("[artifact_handlers.ts] OPENAI_API_KEY environment variable is not set");
  }

  const openAIModel = mapProviderModelToOpenAI(model);
  
  const requestBody = {
    model: openAIModel,
    messages: [
      { role: "system", content: TEXT_ARTIFACT_SYSTEM_PROMPT },
      { role: "user", content: title },
    ],
    stream: true,
    temperature: 0.7,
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
    throw new Error(`[artifact_handlers.ts] OpenAI API error: ${response.status} ${errorText}`);
  }

  if (!response.body) {
    throw new Error("[artifact_handlers.ts] No response body from OpenAI API");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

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
            return;
          }

          try {
            const data = JSON.parse(dataStr);
            const choice = data.choices?.[0];

            if (!choice) {
              continue;
            }

            // Handle text delta chunks
            if (choice.delta?.content) {
              yield {
                type: "data-textDelta",
                data: choice.delta.content,
              };
            }
          } catch (parseError) {
            console.warn("[artifact_handlers.ts] Failed to parse SSE line:", parseError);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Generates code artifact content by streaming from OpenAI
 * Uses structured output to ensure complete code
 * Yields complete code chunks (not incremental like text)
 */
export async function* generateCodeArtifact(
  title: string,
  model: string = "gpt-4o"
): AsyncGenerator<{
  type: string;
  data: string | null;
}, void, unknown> {
  if (!OPENAI_API_KEY) {
    throw new Error("[artifact_handlers.ts] OPENAI_API_KEY environment variable is not set");
  }

  const openAIModel = mapProviderModelToOpenAI(model);
  
  const requestBody = {
    model: openAIModel,
    messages: [
      { role: "system", content: CODE_ARTIFACT_SYSTEM_PROMPT },
      { role: "user", content: title },
    ],
    stream: true,
    temperature: 0.3,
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
    throw new Error(`[artifact_handlers.ts] OpenAI API error: ${response.status} ${errorText}`);
  }

  if (!response.body) {
    throw new Error("[artifact_handlers.ts] No response body from OpenAI API");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulatedCode = "";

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
            // Send final accumulated code if any
            if (accumulatedCode) {
              yield {
                type: "data-codeDelta",
                data: accumulatedCode,
              };
            }
            return;
          }

          try {
            const data = JSON.parse(dataStr);
            const choice = data.choices?.[0];

            if (!choice) {
              continue;
            }

            // Accumulate code chunks
            if (choice.delta?.content) {
              accumulatedCode += choice.delta.content;
              
              // For code, we send complete accumulated content each time
              // This is different from text which sends incremental chunks
              yield {
                type: "data-codeDelta",
                data: accumulatedCode,
              };
            }
          } catch (parseError) {
            console.warn("[artifact_handlers.ts] Failed to parse SSE line:", parseError);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Generates sheet artifact content by streaming from OpenAI
 * Uses structured output to ensure complete CSV data
 * Yields complete CSV chunks (not incremental like text)
 */
export async function* generateSheetArtifact(
  title: string,
  model: string = "gpt-4o"
): AsyncGenerator<{
  type: string;
  data: string | null;
}, void, unknown> {
  if (!OPENAI_API_KEY) {
    throw new Error("[artifact_handlers.ts] OPENAI_API_KEY environment variable is not set");
  }

  const openAIModel = mapProviderModelToOpenAI(model);
  
  const requestBody = {
    model: openAIModel,
    messages: [
      { role: "system", content: SHEET_ARTIFACT_SYSTEM_PROMPT },
      { role: "user", content: title },
    ],
    stream: true,
    temperature: 0.3,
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
    throw new Error(`[artifact_handlers.ts] OpenAI API error: ${response.status} ${errorText}`);
  }

  if (!response.body) {
    throw new Error("[artifact_handlers.ts] No response body from OpenAI API");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulatedData = "";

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
            // Send final accumulated data if any
            if (accumulatedData) {
              yield {
                type: "data-textDelta",
                data: accumulatedData,
              };
            }
            return;
          }

          try {
            const data = JSON.parse(dataStr);
            const choice = data.choices?.[0];

            if (!choice) {
              continue;
            }

            // Accumulate data chunks
            if (choice.delta?.content) {
              accumulatedData += choice.delta.content;
              
              // For sheets, we send complete accumulated content each time
              // This is similar to code artifacts
              yield {
                type: "data-textDelta",
                data: accumulatedData,
              };
            }
          } catch (parseError) {
            console.warn("[artifact_handlers.ts] Failed to parse SSE line:", parseError);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Main entry point to generate artifact content based on kind
 */
export async function* generateArtifactContent(
  kind: ArtifactKind,
  title: string,
  model?: string
): AsyncGenerator<{
  type: string;
  data: string | null;
}, void, unknown> {
  if (kind === "text") {
    yield* generateTextArtifact(title, model);
  } else if (kind === "code") {
    yield* generateCodeArtifact(title, model);
  } else if (kind === "sheet") {
    yield* generateSheetArtifact(title, model);
  } else {
    throw new Error(`[artifact_handlers.ts] Unknown artifact kind: ${kind}`);
  }
}
