import {z} from 'zod';
import {ProviderIdSchema, SearchModeSchema, type ProviderId, type SearchMode} from './setup';
import {json, orgBase, request} from './http';

const AppSettingsSchema = z
  .object({
    provider: ProviderIdSchema,
    configured_providers: z.array(ProviderIdSchema),
    chat_models: z.array(z.string()),
    chat_model: z.string().nullable(),
    effective_chat_model: z.string(),
    default_chat_model: z.string(),
    embedding_model: z.string(),
    embedding_models: z.array(z.string()),
    chunk_size: z.number().int(),
    chunk_overlap: z.number().int(),
    search_mode: SearchModeSchema,
    updated_at: z.string(),
  })
  .transform((row) => ({
    /** The chosen model, or null to use the default. */
    chatModel: row.chat_model,
    provider: row.provider,
    configuredProviders: row.configured_providers,
    chatModels: row.chat_models,
    /** The model answers actually use: the chosen one, or the default. */
    effectiveChatModel: row.effective_chat_model,
    defaultChatModel: row.default_chat_model,
    embeddingModel: row.embedding_model,
    /** The embedding models the backend supports. */
    embeddingModels: row.embedding_models,
    chunkSize: row.chunk_size,
    chunkOverlap: row.chunk_overlap,
    searchMode: row.search_mode,
    updatedAt: row.updated_at,
  }));

export type AppSettings = z.output<typeof AppSettingsSchema>;

/** Only the fields being changed. `chatModel: null` goes back to the default model. */
export interface SettingsChanges {
  chatModel?: string | null;
  provider?: ProviderId;
  apiKey?: string;
  embeddingModel?: string;
  chunkSize?: number;
  chunkOverlap?: number;
  searchMode?: SearchMode;
}

export function getSettings(orgId: string, signal?: AbortSignal): Promise<AppSettings> {
  return request(`${orgBase(orgId)}/settings`, {method: 'GET'}, AppSettingsSchema, signal);
}

export function updateSettings(orgId: string, changes: SettingsChanges, signal?: AbortSignal): Promise<AppSettings> {
  // The backend forbids unknown fields and rejects null for everything but the chat model, so only the fields that are set are sent.
  const body: Record<string, string | number | null> = {};
  if (changes.provider !== undefined) body['provider'] = changes.provider;
  if (changes.apiKey !== undefined) body['api_key'] = changes.apiKey;
  if (changes.chatModel !== undefined) body['chat_model'] = changes.chatModel;
  if (changes.embeddingModel !== undefined) body['embedding_model'] = changes.embeddingModel;
  if (changes.chunkSize !== undefined) body['chunk_size'] = changes.chunkSize;
  if (changes.chunkOverlap !== undefined) body['chunk_overlap'] = changes.chunkOverlap;
  if (changes.searchMode !== undefined) body['search_mode'] = changes.searchMode;
  return request(`${orgBase(orgId)}/settings`, json('PATCH', body), AppSettingsSchema, signal);
}
