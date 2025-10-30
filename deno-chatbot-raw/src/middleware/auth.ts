import { Context, Next, Router } from "@oak/oak";
import { is_legit_bearer } from "../utils/is_legit_bearer.ts";

export const authMiddleware = async (ctx: Context, next: Next) => {
  try {
    const headers = ctx.request.headers;

    const authResult = await is_legit_bearer(headers);

    

    if (!authResult.success) {
      throw new Deno.errors.PermissionDenied("Unauthorized");
    }
    
    // Add the auth result to context for use in route handlers
    ctx.state.auth = authResult;
    
    await next();
  } catch (error) {
    console.error('[LINE 22][auth.ts] Auth middleware error:', error);
    
    // Handle specific Deno errors
    if (error instanceof Deno.errors.PermissionDenied) {
      ctx.response.status = 401;
      ctx.response.body = {
        success: false,
        error: error.message
      };
    } else if (error instanceof Deno.errors.InvalidData) {
      ctx.response.status = 400;
      ctx.response.body = {
        success: false,
        error: "Invalid authentication data"
      };
    } else {
      // Handle other errors
      ctx.response.status = 500;
      ctx.response.body = {
        success: false,
        error: "Authentication error"
      };
    }
  }
};
