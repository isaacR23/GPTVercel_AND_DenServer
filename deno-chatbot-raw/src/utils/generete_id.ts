import { customAlphabet } from "nanoid";
export const generate_id = () => {
    // it should be 16 characters long only lowercase and uppercase english alphabet allowed

    // The previous usage was incorrect: nanoid(16, charset) is not a valid signature.
    // The correct way is to use a customAlphabet.
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    // const { customAlphabet } = require('nanoid');
    const nanoid = customAlphabet(alphabet, 16);

    return nanoid();
};