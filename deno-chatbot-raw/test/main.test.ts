import { Application } from "jsr:@oak/oak";
import { createStreamRouter } from "../src/routes/stream.ts";









        // Create request to ping-on endpoint
      //   const req = new Request('http://localhost:8080/server-management/ping-on', {
      //     method: 'POST',
      //     body: JSON.stringify(await jwe(bodyData)),
      //     headers: {
      //         'Content-Type': 'application/json',
      //     },
      // });
      
      // // Create app and handle request
      // const app = new Application();
      // app.use(serverManagementRouter.routes());
      // const response = await app.handle(req);
      // const body = await response?.json();





/**
 * Helper function to create a test app with the stream router
 */
function createTestApp() {
  const app = new Application();
  const streamRouter = createStreamRouter(null);
  app.use(streamRouter.routes());
  return app;
}

/**
 * Helper function to make HTTP requests to the Oak app
 */
async function makeRequest(
  app: Application,
  method: string,
  path: string,
  body?: unknown
): Promise<Response> {
  const url = new URL(`http://localhost${path}`);
  const request = new Request(url, {
    method,
    headers: {
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const response = await app.handle(request);
  if (!response) {
    throw new Error("Failed to handle request");
  }
  return response;
}

/**
 * Helper function to parse SSE stream
 */
async function parseSSEStream(stream: ReadableStream<Uint8Array>): Promise<Array<Record<string, unknown>>> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events: Array<Record<string, unknown>> = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          try {
            const data = JSON.parse(line.slice(6));
            events.push(data);
          } catch {
            // Skip invalid JSON
          }
        }
      }
    }

    // Process any remaining buffer data after stream ends
    if (buffer.trim()) {
      const finalLines = buffer.split("\n\n");
      for (const line of finalLines) {
        if (line.trim() && line.startsWith("data: ")) {
          try {
            const data = JSON.parse(line.slice(6));
            events.push(data);
          } catch {
            // Skip invalid JSON
          }
        }
      }
    }
  } catch (error) {
    console.error("[test/main.test.ts][69] Error parsing SSE stream:", error);
    throw error;
  } finally {
    // Cancel the reader to ensure stream is fully consumed
    try {
      await reader.cancel();
    } catch {
      // Reader may already be cancelled or closed, ignore
    }
    reader.releaseLock();
  }

  return events;
}

Deno.test({
  name: "POST /api/chat/stream - Success call",
  ignore: false,
}, async () => {
  const app = createTestApp();
  
  const requestBody = {
    providerModelId: "xai/grok-2-vision-1212",
    messages: [{ role: "user", content: "Hello, can you help me count up to 10?" }],
    system: "You are a helpful assistant.",
    maxTokens: 100,
    temperature: 0.7,
  };

  console.log("[test/main.test.ts][116][TEST] Making streaming request:", JSON.stringify(requestBody, null, 2));

  const response = await makeRequest(app, "POST", "/api/chat/stream", requestBody);

  console.log("[test/main.test.ts][120][TEST] Response status:", response.status);
  console.log("[test/main.test.ts][121][TEST] Response headers:", Object.fromEntries(response.headers.entries()));

  if (response.status === 401) {
    console.log("[test/main.test.ts][124][TEST] OpenAI API key not set - skipping test");
    return;
  }

  if (response.body) {
    const events = await parseSSEStream(response.body);
    console.log("[test/main.test.ts][130][TEST] Received SSE events:", events.length);
    console.log("[test/main.test.ts][131][TEST] Event types:", events.map((e) => e.type));
    console.log("[test/main.test.ts][132][TEST] First event:", events[0]);
    console.log("[test/main.test.ts][133][TEST] Last event:", events[events.length - 1]);
    
    // Log text deltas if any
    const textDeltas = events.filter((e) => e.type === "text-delta");
    if (textDeltas.length > 0) {
      console.log("[test/main.test.ts][138][TEST] Text delta chunks:", textDeltas.length);
      console.log("[test/main.test.ts][139][TEST] Combined text:", textDeltas.map((e) => e.delta || e.textDelta).join(""));
    }

    // Check for finish event
    const finishEvent = events.find((e) => e.type === "finish");
    if (finishEvent) {
      console.log("[test/main.test.ts][145][TEST] Finish event found:", finishEvent);
    } else {
      console.log("[test/main.test.ts][147][TEST] WARNING: No finish event found");
    }

    // Ensure stream is fully consumed/cancelled to prevent resource leaks
    try {
      if (response.body && response.body.locked) {
        await response.body.cancel();
      }
    } catch {
      // Stream may already be consumed or cancelled, ignore
    }
  } else {
    console.log("[test/main.test.ts][150][TEST] No response body");
  }
});

Deno.test(
  {
    name: "POST /api/chat/stream - Error call (missing providerModelId)",
    ignore: true,
  },
  async () => {
  const app = createTestApp();
  
  const requestBody = {
    messages: [{ role: "user", content: "Hello" }],
  };

  console.log("[test/main.test.ts][166][TEST] Making streaming request without providerModelId");

  const response = await makeRequest(app, "POST", "/api/chat/stream", requestBody);

  console.log("[test/main.test.ts][170][TEST] Response status:", response.status);
  console.log("[test/main.test.ts][171][TEST] Response headers:", Object.fromEntries(response.headers.entries()));

  const body = await response.json().catch(() => null);
  console.log("[test/main.test.ts][174][TEST] Response body:", body);
});

Deno.test({
  name: "POST /api/chat/generate - Success call",
  ignore: true,
}, async () => {
  const app = createTestApp();
  
  const requestBody = {
    providerModelId: "xai/grok-2-1212",
    messages: [{ role: "user", content: "Say hello in a short poem" }],
    maxTokens: 10,
    temperature: 0.7,
  };

  console.log("[test/main.test.ts][190][TEST] Making generate request:", JSON.stringify(requestBody, null, 2));

  const response = await makeRequest(app, "POST", "/api/chat/generate", requestBody);

  console.log("[test/main.test.ts][194][TEST] Response status:", response.status);
  console.log("[test/main.test.ts][195][TEST] Response headers:", Object.fromEntries(response.headers.entries()));

  if (response.status === 401) {
    console.log("[test/main.test.ts][198][TEST] OpenAI API key not set - skipping test");
    return;
  }

  const body = await response.json().catch(() => null);
  console.log("[test/main.test.ts][203][TEST] Response body:", JSON.stringify(body, null, 2));
  
  if (body) {
    console.log("[test/main.test.ts][206][TEST] Finish reason:", body.finishReason);
    console.log("[test/main.test.ts][207][TEST] Usage:", body.usage);
    console.log("[test/main.test.ts][208][TEST] Content items:", body.content?.length || 0);
    if (body.content && body.content.length > 0) {
      console.log("[test/main.test.ts][210][TEST] First content item:", body.content[0]);
    }
  }
});

Deno.test({
  name: "POST /api/chat/generate - Error call (missing providerModelId)",
  ignore: true,
}, async () => {
  const app = createTestApp();
  
  const requestBody = {
    messages: [{ role: "user", content: "Hello" }],
  };

  console.log("[test/main.test.ts][225][TEST] Making generate request without providerModelId");

  const response = await makeRequest(app, "POST", "/api/chat/generate", requestBody);

  console.log("[test/main.test.ts][229][TEST] Response status:", response.status);
  console.log("[test/main.test.ts][230][TEST] Response headers:", Object.fromEntries(response.headers.entries()));

  const body = await response.json().catch(() => null);
  console.log("[test/main.test.ts][233][TEST] Response body:", body);
});

// Tests for OpenAI utility functions
Deno.test({
  name: "mapProviderModelToOpenAI - Success calls",
  ignore: true,
}, async () => {
  const { mapProviderModelToOpenAI } = await import("../src/utils/openai.ts");
  
  const testCases = [
    { input: "xai/grok-2-vision-1212", expected: "gpt-4o" },
    { input: "xai/grok-3-mini", expected: "gpt-4o-mini" },
    { input: "xai/grok-2-1212", expected: "gpt-4o" },
    { input: "unknown-model", expected: "gpt-4o" }, // fallback
  ];

  console.log("[test/main.test.ts][250][TEST] Testing mapProviderModelToOpenAI function");
  
  for (const testCase of testCases) {
    const result = mapProviderModelToOpenAI(testCase.input);
    console.log(`[test/main.test.ts][254][TEST] Input: "${testCase.input}" -> Output: "${result}" (expected: "${testCase.expected}")`);
  }
});

Deno.test({
  name: "convertToOpenAIFormat - Success call",
  ignore: true,
}, async () => {
  const { convertToOpenAIFormat } = await import("../src/utils/openai.ts");
  
  const inputOptions = {
    messages: [
      { role: "user", content: "Hello" },
      { role: "assistant", content: "Hi there!" },
    ],
    system: "You are a helpful assistant",
    maxTokens: 100,
    temperature: 0.7,
    topP: 0.9,
    stopSequences: ["STOP"],
  };

  console.log("[test/main.test.ts][276][TEST] Testing convertToOpenAIFormat function");
  console.log("[test/main.test.ts][277][TEST] Input options:", JSON.stringify(inputOptions, null, 2));

  const result = convertToOpenAIFormat(inputOptions);
  
  console.log("[test/main.test.ts][281][TEST] Output format:", JSON.stringify(result, null, 2));
  console.log("[test/main.test.ts][282][TEST] Messages count:", result.messages?.length || 0);
  console.log("[test/main.test.ts][283][TEST] Has system message:", result.messages?.some((m: { role: string }) => m.role === "system") || false);
  console.log("[test/main.test.ts][284][TEST] Max tokens:", result.max_tokens);
  console.log("[test/main.test.ts][285][TEST] Temperature:", result.temperature);
  console.log("[test/main.test.ts][286][TEST] Top P:", result.top_p);
  console.log("[test/main.test.ts][287][TEST] Stop sequences:", result.stop);
});

Deno.test({
  name: "convertToOpenAIFormat - With tools",
  ignore: true,
}, async () => {
  const { convertToOpenAIFormat } = await import("../src/utils/openai.ts");
  
  const inputOptions = {
    messages: [{ role: "user", content: "Get weather for San Francisco" }],
    tools: {
      getWeather: {
        description: "Get weather information",
        parameters: {
          type: "object",
          properties: {
            location: { type: "string" },
          },
        },
      },
    },
  };

  console.log("[test/main.test.ts][311][TEST] Testing convertToOpenAIFormat with tools");
  console.log("[test/main.test.ts][312][TEST] Input options:", JSON.stringify(inputOptions, null, 2));

  const result = convertToOpenAIFormat(inputOptions);
  
  console.log("[test/main.test.ts][316][TEST] Output format:", JSON.stringify(result, null, 2));
  console.log("[test/main.test.ts][317][TEST] Tools count:", result.tools?.length || 0);
  if (result.tools && result.tools.length > 0) {
    console.log("[test/main.test.ts][319][TEST] First tool:", JSON.stringify(result.tools[0], null, 2));
  }
});

Deno.test({
  name: "convertToOpenAIFormat - Error call (empty options)",
  ignore: true,
}, async () => {
  const { convertToOpenAIFormat } = await import("../src/utils/openai.ts");
  
  const inputOptions = {};

  console.log("[test/main.test.ts][331][TEST] Testing convertToOpenAIFormat with empty options");

  const result = convertToOpenAIFormat(inputOptions);
  
  console.log("[test/main.test.ts][335][TEST] Output format:", JSON.stringify(result, null, 2));
  console.log("[test/main.test.ts][336][TEST] Messages count:", result.messages?.length || 0);
  console.log("[test/main.test.ts][337][TEST] Has tools:", !!result.tools);
});

