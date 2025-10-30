// src/utils/app_naming.ts

export const get_app_name = (id_chat: string, id_repo: string) => {
    // Remove ALL non-Fly.io-compliant characters from id_repo
    const cleanRepo = id_repo
        .toLowerCase()                    // Convert to lowercase
        .replace(/[^a-z0-9-]/g, '');     // Keep only: a-z, 0-9, -
    
    const raw = `${id_chat}-${cleanRepo}`;
    return raw;
}

export const parse_app_name = (app_name: string): { id_chat: string} => {

    const parts = app_name.split('-');
    
    return {
        id_chat: parts[0]+'-'+parts[1]+'-'+parts[2]+'-'+parts[3]+'-'+parts[4],
    }
}
