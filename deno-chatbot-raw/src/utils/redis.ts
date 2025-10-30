import { Redis } from "@upstash/redis";

let redisClient: Redis | null = null;

export function getRedisClient(): Redis {
  if (!redisClient) {
    const redisUrl = Deno.env.get("REDIS_URL");
    const redisToken = Deno.env.get("REDIS_TOKEN");
    
    if (!redisUrl) {
      throw new Error("[LINE 10][redis.ts] REDIS_URL environment variable is not set");
    }

    try {
      // Upstash Redis requires both URL and token
      redisClient = new Redis({
        url: redisUrl,
        token: redisToken || "",
      });
      console.log("[LINE 18][redis.ts] Redis client initialized successfully");
    } catch (error) {
      console.error("[LINE 21][redis.ts] Failed to initialize Redis client:", error);
      throw error;
    }
  }

  return redisClient;
}

export function isRedisAvailable(): boolean {
  try {
    const redisUrl = Deno.env.get("REDIS_URL");
    return redisUrl !== undefined && redisUrl !== "";
  } catch {
    return false;
  }
}
