import { CompactEncrypt } from 'jose'

export const jwe = async (data: any) => {
    const secret_key = Deno.env.get('JWE_SECRET_KEY')
    if(!secret_key){
        throw new Deno.errors.InvalidData('[LINE 6][jwe.ts] JWE_SECRET_KEY is not set')
    }
    const secret = new TextEncoder().encode(secret_key)
    const encoder = new TextEncoder()

    const jwe = await new CompactEncrypt(encoder.encode(JSON.stringify(data)))
        .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
        .encrypt(secret)

    return {encrypted: jwe}
}