import { Redis } from "@upstash/redis";

export interface StreamMetadata {
  chatId: string;
  createdAt: number;
  complete: boolean;
  lastPosition: number;
}

export class StreamManager {
  private readonly STREAM_TTL_SECONDS = 24 * 60 * 60; // 24 hours

  constructor(private redis: Redis) {}

  /**
   * Writes a chunk to Redis stream
   */
  async writeChunk(streamId: string, chunk: string): Promise<void> {
    const chunkKey = `stream:${streamId}:chunks`;
    const metaKey = `stream:${streamId}:meta`;

    try {
      // Append chunk to list
      await this.redis.rpush(chunkKey, chunk);

      // Update metadata with last position
      const currentLength = await this.redis.llen(chunkKey);
      await this.redis.hset(metaKey, {
        lastPosition: currentLength,
      });

      // Set TTL for both keys
      await this.redis.expire(chunkKey, this.STREAM_TTL_SECONDS);
      await this.redis.expire(metaKey, this.STREAM_TTL_SECONDS);
    } catch (error) {
      console.error(`[LINE 31][stream_manager.ts] Failed to write chunk for stream ${streamId}:`, error);
      throw error;
    }
  }

  /**
   * Initializes stream metadata
   */
  async initializeStream(streamId: string, chatId: string): Promise<void> {
    const metaKey = `stream:${streamId}:meta`;
    const chatStreamsKey = `chat:${chatId}:streams`;

    try {
      // Store stream metadata
      await this.redis.hset(metaKey, {
        chatId,
        createdAt: Date.now(),
        complete: false,
        lastPosition: 0,
      });

      // Add streamId to chat's stream list
      await this.redis.rpush(chatStreamsKey, streamId);

      // Set TTL
      await this.redis.expire(metaKey, this.STREAM_TTL_SECONDS);
      await this.redis.expire(chatStreamsKey, this.STREAM_TTL_SECONDS);

      // Store reverse mapping for quick lookup
      await this.redis.set(`stream:${streamId}:chatId`, chatId, {
        ex: this.STREAM_TTL_SECONDS,
      });
    } catch (error) {
      console.error(`[LINE 58][stream_manager.ts] Failed to initialize stream ${streamId}:`, error);
      throw error;
    }
  }

  /**
   * Reads chunks from Redis starting from a specific position
   */
  async readChunks(streamId: string, fromPosition = 0): Promise<ReadableStream<Uint8Array>> {
    const chunkKey = `stream:${streamId}:chunks`;
    const encoder = new TextEncoder();
    const manager = this;

    return new ReadableStream({
      async start(controller) {
        try {
          const chunks = await manager.redis.lrange(chunkKey, fromPosition, -1);

          if (chunks.length === 0) {
            controller.close();
            return;
          }

          for (const chunk of chunks) {
            if (typeof chunk === "string") {
              controller.enqueue(encoder.encode(chunk));
            }
          }

          controller.close();
        } catch (error) {
          console.error(`[LINE 87][stream_manager.ts] Failed to read chunks for stream ${streamId}:`, error);
          controller.error(error);
        }
      },
    });
  }

  /**
   * Gets stream status
   */
  async getStreamStatus(streamId: string): Promise<{ exists: boolean; complete: boolean; metadata?: StreamMetadata }> {
    const metaKey = `stream:${streamId}:meta`;

    try {
      const meta = await this.redis.hgetall(metaKey);

      if (!meta || Object.keys(meta).length === 0) {
        return { exists: false, complete: false };
      }

      const metadata: StreamMetadata = {
        chatId: meta.chatId as string,
        createdAt: Number(meta.createdAt),
        complete: meta.complete === "true" || meta.complete === true,
        lastPosition: Number(meta.lastPosition) || 0,
      };

      return {
        exists: true,
        complete: metadata.complete,
        metadata,
      };
    } catch (error) {
      console.error(`[LINE 119][stream_manager.ts] Failed to get stream status for ${streamId}:`, error);
      return { exists: false, complete: false };
    }
  }

  /**
   * Marks stream as complete
   */
  async markStreamComplete(streamId: string): Promise<void> {
    const metaKey = `stream:${streamId}:meta`;

    try {
      await this.redis.hset(metaKey, {
        complete: true,
      });
    } catch (error) {
      console.error(`[LINE 135][stream_manager.ts] Failed to mark stream ${streamId} as complete:`, error);
      throw error;
    }
  }

  /**
   * Gets the latest streamId for a chatId
   */
  async getLatestStreamId(chatId: string): Promise<string | null> {
    const chatStreamsKey = `chat:${chatId}:streams`;

    try {
      const streamIds = await this.redis.lrange(chatStreamsKey, -1, -1);
      
      if (streamIds.length === 0 || typeof streamIds[0] !== "string") {
        return null;
      }

      return streamIds[0];
    } catch (error) {
      console.error(`[LINE 153][stream_manager.ts] Failed to get latest streamId for chat ${chatId}:`, error);
      return null;
    }
  }

  /**
   * Cleans up stream data
   */
  async cleanupStream(streamId: string): Promise<void> {
    try {
      const meta = await this.getStreamStatus(streamId);
      
      if (!meta.metadata) {
        return;
      }

      const chatId = meta.metadata.chatId;
      const chunkKey = `stream:${streamId}:chunks`;
      const metaKey = `stream:${streamId}:meta`;
      const chatStreamsKey = `chat:${chatId}:streams`;

      // Delete all keys
      await this.redis.del(chunkKey, metaKey, `stream:${streamId}:chatId`);
      
      // Remove from chat's stream list
      await this.redis.lrem(chatStreamsKey, 0, streamId);
    } catch (error) {
      console.error(`[LINE 177][stream_manager.ts] Failed to cleanup stream ${streamId}:`, error);
      // Don't throw - cleanup failures shouldn't break the app
    }
  }
}
