

const admin_secret = 'admin_secret'

export const is_legit_bearer = async (headers: any) => {
 
    const authorization = headers.get("authorization")
    const bearer = headers.get("bearer")
    if (!authorization && bearer !== admin_secret) {
        return { success: false, message: "Missing Authorization header" };
      }

      if (
        !(await verify_bearer(authorization)) &&
        authorization != admin_secret &&
        bearer != admin_secret
      ) {
        return { success: false, message: "Unauthorized" };
      }

      return { success: true, message: "Legit bearer" };

}



export const verify_bearer = async (bearer: string) => {

    if(bearer.startsWith('Bearer ')) {
        bearer = bearer.slice(7)
    }

    const secret_key = 'sEX4yaxyGwe3Gz6HYxc7Hpak4MCs7SVO'
    const secret_message = 'this_test_message'
    try {
        const decoded = await decode(bearer, secret_key)
        if(typeof decoded !== 'string') return false
        const parsed = JSON.parse(decoded as string)
        const { time_now_utc_timestamp_base64, secret_message: msg } = parsed
        if (msg !== secret_message) return false
        if (typeof time_now_utc_timestamp_base64 !== 'string') return false
        const timestamp = parseInt(atob(time_now_utc_timestamp_base64), 10)
        const now = Date.now()
        if (Math.abs(now - timestamp) > 30000) return false
        return true
    } catch (e) {
        return false
    }
}   


/**
 * Decrypt encrypted text with key (must be valid 32 chars AES key)
 * @param {string} cipherText - Base64 encoded encrypted data
 * @param {string} key - 32 character AES key
 * @returns {string|number[]} - Decrypted data
 */
export const decode = async (cipherText: string, key: string): Promise<string | number[]> => {
    try {
      // Validate key length (32 characters for AES-256)
      if (key.length !== 32) {
        throw new Error('Key must be exactly 32 characters long for AES-256');
      }
  
      // Decode base64 cipher text
      const combined = new Uint8Array(
        atob(cipherText).split('').map(c => c.charCodeAt(0))
      );
  
      // Extract IV (first 12 bytes) and encrypted data
      const iv = combined.slice(0, 12);
      const encryptedData = combined.slice(12);
  
      // Convert key string to ArrayBuffer
      const keyBuffer = new TextEncoder().encode(key);
  
      // Import the key for AES-GCM
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBuffer,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );
  
      // Decrypt the data
      const decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: iv
        },
        cryptoKey,
        encryptedData
      );
  
      // Convert back to string
      const decryptedString = new TextDecoder().decode(decryptedBuffer);
  
      // Try to detect if original data was a number array
      // This is a heuristic - PocketBase might have different logic
      if (isLikelyNumberArray(decryptedString)) {
        return Array.from(decryptedString).map(c => c.charCodeAt(0));
      }
  
      return decryptedString;
  
    } catch (error: unknown) {
      return 'DECRYPTION_FAILED'
    }
  };

/**
 * Helper function to detect if a string likely represents a number array
 * This is a heuristic and may need adjustment based on your use case
 */
const isLikelyNumberArray = (str: string): boolean => {
    // Simple heuristic: if string contains mostly non-printable characters
    // it was probably originally a number array
    const nonPrintableCount = Array.from(str).filter(c => {
      const code = c.charCodeAt(0);
      return code < 32 || code > 126;
    }).length;
    
    return nonPrintableCount > str.length * 0.3;
  };