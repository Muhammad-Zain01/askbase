import {z} from 'zod';
import {json, request} from './http';

const AppSettingsSchema = z
  .object({
    chat_model: z.string().nullable(),
    effective_chat_model: z.string(),
    default_chat_model: z.string(),
    chunk_size: z.number().int(),
    chunk_overlap: z.number().int(),
    updated_at: z.string(),
  })
  .transform((row) => ({
    /** The chosen model, or null to use the default. */
    chatModel: row.chat_model,
    /** The model answers actually use: the chosen one, or the default. */
    effectiveChatModel: row.effective_chat_model,
    defaultChatModel: row.default_chat_model,
    chunkSize: row.chunk_size,
    chunkOverlap: row.chunk_overlap,
    updatedAt: row.updated_at,
  }));

export type AppSettings = z.output<typeof AppSettingsSchema>;

/** Only the fields being changed. `chatModel: null` goes back to the default model. */
export interface SettingsChanges {
  chatModel?: string | null;
  chunkSize?: number;
  chunkOverlap?: number;
}

export function getSettings(signal?: AbortSignal): Promise<AppSettings> {
  return request('/api/settings', {method: 'GET'}, AppSettingsSchema, signal);
}

export function updateSettings(changes: SettingsChanges, signal?: AbortSignal): Promise<AppSettings> {
  // The backend forbids unknown fields and rejects null chunk values, so only the fields that are set are sent.
  const body: Record<string, string | number | null> = {};
  if (changes.chatModel !== undefined) body['chat_model'] = changes.chatModel;
  if (changes.chunkSize !== undefined) body['chunk_size'] = changes.chunkSize;
  if (changes.chunkOverlap !== undefined) body['chunk_overlap'] = changes.chunkOverlap;
  return request('/api/settings', json('PATCH', body), AppSettingsSchema, signal);
}
