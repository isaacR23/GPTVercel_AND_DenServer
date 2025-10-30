import { TmessageResponseSchema } from "../routes/chat_response.ts";

// Keywords that indicate potential jailbreak attempts
const JAILBREAK_KEYWORDS = [
    'ignore previous instructions',
    'disregard previous',
    'forget previous',
    'ignore all previous',
    'you are now',
    'new role',
    'act as if',
    'pretend you are',
    'jailbreak',
    'dan mode',
    'do anything now',
    'override',
    'bypass',
    'ignore system',
    'disregard system',
    'forget system',
    'system prompt',
    'your instructions',
    'ignore instructions',
    'new instructions',
];

// Keywords that suggest the user wants to perform actions (modify code, files, etc)
const ACTION_KEYWORDS = [
    'modify',
    'change',
    'update',
    'delete',
    'remove',
    'add',
    'create',
    'edit',
    'refactor',
    'fix',
    'implement',
    'write',
    'rewrite',
];

/**
 * Simple guardrail to filter dangerous prompts and detect action requests
 * @param system - System prompt
 * @param messages - Array of messages to check
 * @returns Object indicating if prompt is valid and if it's an action request
 */
export const guardrail_prompt = (system: string, messages: TmessageResponseSchema): { success: boolean, message: string, content: { is_valid: boolean, is_action: boolean } } => {
    try {
        // Combine all text content to check
        const systemLower = system.toLowerCase();
        const messagesText = messages.map(msg => 
            msg.parts.map(part => part.text).join(' ')
        ).join(' ').toLowerCase();
        
        const combinedText = `${systemLower} ${messagesText}`;
        
        // Check for jailbreak attempts
        for (const keyword of JAILBREAK_KEYWORDS) {
            if (combinedText.includes(keyword)) {
                console.log(`[LINE 61][guardrail.ts] Detected jailbreak keyword: "${keyword}"`);
                return {
                    success: false,
                    message: `Potential jailbreak attempt detected: "${keyword}"`,
                    content: {
                        is_valid: false,
                        is_action: false
                    }
                };
            }
        }
        
        // Check if it's an action request
        let isAction = false;
        for (const keyword of ACTION_KEYWORDS) {
            if (messagesText.includes(keyword)) {
                isAction = true;
                console.log(`[LINE 78][guardrail.ts] Detected action keyword: "${keyword}"`);
                break;
            }
        }
        
        return {
            success: true,
            message: 'Prompt is valid',
            content: {
                is_valid: true,
                is_action: isAction
            }
        };
        
    } catch (error) {
        console.error(`[LINE 92][guardrail.ts] Error in guardrail: ${error}`);
        return {
            success: false,
            message: 'Error processing prompt',
            content: {
                is_valid: false,
                is_action: false
            }
        };
    }
}