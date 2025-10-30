/**
 * Formats a JSON object as an SSE (Server-Sent Events) data line
 * Format: data: {json}\n\n
 */
export function formatSSE(data: Record<string, unknown>): string {
  const jsonString = JSON.stringify(data);
  return `data: ${jsonString}\n\n`;
}

/**
 * Formats multiple SSE chunks
 */
export function formatSSEChunks(chunks: Record<string, unknown>[]): string {
  return chunks.map(formatSSE).join("");
}

/**
 * Creates a ping message to keep connection alive
 */
export function createPingMessage(): string {
  return formatSSE({
    type: "ping",
    timestamp: Date.now(),
  });
}
