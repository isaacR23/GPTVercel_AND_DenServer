

export const get_bearer = async (secret_key_option: string | null = null) => {
  let secret_key = 'sEX4yaxyGwe3Gz6HYxc7Hpak4MCs7SVO'
  if(secret_key_option !== null){
    secret_key = secret_key_option
  }
    const secret_message = 'this_test_message'
    // Get current UTC time
    const time_now_utc = new Date().toISOString()
    const time_now_utc_timestamp = new Date(time_now_utc).getTime()
    const time_now_utc_timestamp_base64 = btoa(time_now_utc_timestamp.toString())
    const time_now_utc_timestamp_base64_encoded = encode(JSON.stringify({
        time_now_utc_timestamp_base64,
        secret_message
    }), secret_key)
    const bearer = time_now_utc_timestamp_base64_encoded
    return bearer
}   


/**
 * Encrypt data with the specified key (must be valid 32 char AES key)
 * @param {string|number[]} data - The data to encrypt
 * @param {string} key - 32 character AES key
 * @returns {string} - Base64 encoded encrypted data with IV prepended
 */
export const encode = async (data: string | number[], key: string): Promise<string> => {
    try {
      // Validate key length (32 characters for AES-256)
      if (key.length !== 32) {
        throw new Error('Key must be exactly 32 characters long for AES-256');
      }
  
      // Convert input data to string if it's an array of numbers
      let dataString: string;
      if (Array.isArray(data)) {
        // Convert number array to string (assuming it represents bytes)
        dataString = String.fromCharCode(...data);
      } else {
        dataString = String(data);
      }
  
      // Generate a random IV (12 bytes for GCM)
      const iv = crypto.getRandomValues(new Uint8Array(12));
  
      // Convert key string to ArrayBuffer
      const keyBuffer = new TextEncoder().encode(key);
  
      // Import the key for AES-GCM
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBuffer,
        { name: 'AES-GCM' },
        false,
        ['encrypt']
      );
  
      // Convert data string to ArrayBuffer
      const dataBuffer = new TextEncoder().encode(dataString);
  
      // Encrypt the data
      const encryptedBuffer = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv: iv
        },
        cryptoKey,
        dataBuffer
      );
  
      // Combine IV and encrypted data
      const encryptedArray = new Uint8Array(encryptedBuffer);
      const combined = new Uint8Array(iv.length + encryptedArray.length);
      combined.set(iv, 0);
      combined.set(encryptedArray, iv.length);
  
      // Convert to base64 string
      return btoa(String.fromCharCode(...combined));
  
    } catch (error: unknown) {
      console.error('Encryption error:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      throw new Error(`Encryption failed: ${errorMessage}`);
    }
  };