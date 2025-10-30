import { compactDecrypt } from 'npm:jose';
import { Context, Next } from "@oak/oak";



export const jweDecryptMiddleware = async (ctx: Context, next: Next) => {
  try {
    // Only process POST requests with a body
    if (ctx.request.method !== "POST") {

      await next();
      return;
    }

    // Get the request body
    const body = await ctx.request.body.json();
    
    // Check if the body contains an encrypted field
    if (!body || !body.encrypted) {
      console.error('[LINE 27][jwe.ts] Missing encrypted field in request body');
      ctx.response.status = 400;
      ctx.response.body = {
        success: false,
        error: 'Request body must contain an "encrypted" field with JWE token'
      };
      return;
    }

    const encryptedToken = body.encrypted;

    // Hardcoded 256-bit (32-byte) key for A256GCM testing
    // Using a readable passphrase that's exactly 32 bytes
    const keyPassphrase = "sEX4yaxyGwe3Gz6HYxc7Hpak4MCs7SVO";
    const encoder = new TextEncoder();
    const HARDCODED_KEY = encoder.encode(keyPassphrase);

    // Decrypt the JWE token
    const { plaintext } = await compactDecrypt(encryptedToken, HARDCODED_KEY);

    // Convert the decrypted plaintext to a string
    const decoder = new TextDecoder();
    const decryptedString = decoder.decode(plaintext);

    // Parse the decrypted data as JSON
    let decryptedData;
    try {
      decryptedData = JSON.parse(decryptedString);
    } catch (parseError) {
      console.error('[LINE 50][jwe.ts] Failed to parse decrypted data as JSON:', parseError);
      ctx.response.status = 400;
      ctx.response.body = {
        success: false,
        error: 'Decrypted data is not valid JSON'
      };
      return;
    }

    // Store the decrypted data in context state for route handlers to access
    // Route handlers should use ctx.state.decryptedBody instead of ctx.request.body.json()
    ctx.state.decryptedBody = decryptedData;

    console.log('[LINE 63][jwe.ts] Successfully decrypted request payload');
    
    await next();
  } catch (error) {
    console.error('[LINE 67][jwe.ts] JWE middleware error:', error);
    
    // Handle specific error types
    if (error instanceof Error) {
      // Check if it's a JWE-related error
      if (error.message.includes('decryption') || error.message.includes('JWE')) {
        ctx.response.status = 400;
        ctx.response.body = {
          success: false,
          error: 'Failed to decrypt JWE token. Invalid token or key.'
        };
        return;
      }
    }
    
    // Generic error response
    ctx.response.status = 500;
    ctx.response.body = {
      success: false,
      error: 'JWE middleware error'
    };
  }
}