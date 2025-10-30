import { Application } from "jsr:@oak/oak";
import { createStreamRouter } from "./src/routes/stream.ts";
import { getRedisClient, isRedisAvailable } from "./src/utils/redis.ts";
import { StreamManager } from "./src/utils/stream_manager.ts";

const app = new Application();

// Initialize Redis and StreamManager
let streamManager: StreamManager | null = null;

if (isRedisAvailable()) {
  try {
    const redis = getRedisClient();
    streamManager = new StreamManager(redis);
    console.log("[LINE 11][main.ts] StreamManager initialized successfully");
  } catch (error) {
    console.warn("[LINE 14][main.ts] Failed to initialize StreamManager:", error);
    console.warn("[LINE 15][main.ts] Resumable streams will be disabled");
  }
} else {
  console.warn("[LINE 18][main.ts] REDIS_URL not set - resumable streams disabled");
}

// Middleware
app.use((ctx, next) => {
  // Add CORS headers
  ctx.response.headers.set("Access-Control-Allow-Origin", "*");
  ctx.response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  ctx.response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  
  // Handle preflight requests
  if (ctx.request.method === "OPTIONS") {
    ctx.response.status = 200;
    return;
  }
  
  return next();
});

// Routes
const streamRouter = createStreamRouter(streamManager);
app.use(streamRouter.routes());

// Error handling
app.use(async (ctx, next) => {
  try {
    await next();
  } catch (err) {
    console.error("[LINE 41][main.ts] Error:", err);
    ctx.response.status = 500;
    ctx.response.body = {
      status: "error",
      message: "Internal server error",
      timestamp: new Date().toISOString()
    };
  }
});

// 404 handler
app.use((ctx) => {
  ctx.response.status = 404;
  ctx.response.body = {
    status: "error",
    message: "Not found",
    timestamp: new Date().toISOString()
  };
});

const port = parseInt(Deno.env.get("PORT") || "8000");
console.log(`🚀 Oak Server starting on port ${port}`);
console.log(`📚 API Documentation available at http://localhost:${port}/docs`);
console.log(`🔍 Health check available at http://localhost:${port}/health`);

app.listen({ port, hostname: "0.0.0.0" });
