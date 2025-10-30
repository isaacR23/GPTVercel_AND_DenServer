import { z } from "@zod/zod";


// ============================================================================
// chats table
// ============================================================================
export const record_chats_schema = z.object({
  id_user: z.number().optional(), // AUTOINCREMENT
  id: z.string().nullable(),
  title: z.string().nullable(),
  userId: z.string(),
  createdAt: z.string().nullable(),
  repo: z.string().nullable(),
  fly_app_token: z.string().nullable(),
});

export type Trecord_chats = z.infer<typeof record_chats_schema>;

// ============================================================================
// messages table
// ============================================================================
export const record_messages_schema = z.object({
  id_messages: z.number().optional(), // AUTOINCREMENT
  id: z.string().nullable(),
  chatId: z.string(),
  role: z.enum(["user", "assistant"]),
  parts: z.string().nullable(), // JSON stored as TEXT
  createdAt: z.string().nullable(),
});

export type Trecord_messages = z.infer<typeof record_messages_schema>;

// ============================================================================
// users table
// ============================================================================
export const record_users_schema = z.object({
  id_user: z.number().optional(), // AUTOINCREMENT
  id: z.string().nullable(),
  email: z.string(),
  name: z.string(),
  avatar: z.string(),
  username: z.string(),
  provider: z.enum(["github", "clerk"]),
  providerId: z.string(),
  createdAt: z.string().optional(), // DEFAULT CURRENT_TIMESTAMP
});

export type Trecord_users = z.infer<typeof record_users_schema>;

// ============================================================================
// reports table
// ============================================================================
export const record_reports_schema = z.object({
  id: z.number().optional(), // AUTOINCREMENT
  id_message: z.string().nullable(),
  id_report: z.string(),
  id_session: z.string(),
  tools: z.number().optional(), // DEFAULT 0
  total_chars: z.number().optional(), // DEFAULT 0
  time_ms: z.string().nullable(),
  prompt: z.string(),
  start_at: z.string(),
  cli_agent: z.string().optional(), // DEFAULT 'cursor'
  branch_name: z.string().nullable(),
  pr_url: z.string().nullable(),
  created_at: z.string().optional(), // DEFAULT datetime('now')
});

export type Trecord_reports = z.infer<typeof record_reports_schema>;

// ============================================================================
// database
// ============================================================================

export const database_record_schema = z.union([
    record_chats_schema,
    record_messages_schema,
    record_users_schema,
    record_reports_schema,
  ]);
  export type Tdatabase_record = z.infer<typeof database_record_schema>;
  

// ============================================================================
// Helper types for Turso fetch results
// ============================================================================
export type TFetchTursoResult = {
  success: boolean;
  data?: any[];
  error?: string;
};

// Individual message type (not array)
export type TMessage = {
  id: string;
  role: 'system' | 'user' | 'assistant';
  parts: Array<{
    type: 'text' | 'reasoning' | 'tool_invocation' | 'file';
    text: string;
  }>;
};

  export type Iresponse<T = object | string | null> = {
    success: boolean;
    message: string;
    content: T;
}
