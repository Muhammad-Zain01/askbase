import {z} from 'zod';
import {ProviderIdSchema, type ProviderId} from './setup';
import {json, orgBase, request, requestNoContent} from './http';

const slot = z.enum(['primary', 'embedding']);
const indexSettings = z.object({
  embedding_model: z.string(), embedding_provider: ProviderIdSchema, embedding_slot: slot,
  chunk_size: z.number().int(), chunk_overlap: z.number().int(),
});

const AppSettingsSchema = z
  .object({
    provider: ProviderIdSchema,
    credentials: z.array(z.object({provider: ProviderIdSchema, slot, roles: z.array(z.string())})),
    embedding_provider: ProviderIdSchema,
    embedding_slot: slot,
    previous_index: indexSettings.nullable(),
    chat_models: z.array(z.string()),
    chat_model: z.string().nullable(),
    effective_chat_model: z.string(),
    default_chat_model: z.string(),
    embedding_model: z.string(),
    embedding_models: z.array(z.string()),
    chunk_size: z.number().int(),
    chunk_overlap: z.number().int(),
    updated_at: z.string(),
  })
  .transform((row) => ({
    /** The chosen model, or null to use the default. */
    chatModel: row.chat_model,
    provider: row.provider,
    credentials: row.credentials,
    embeddingProvider: row.embedding_provider,
    embeddingSlot: row.embedding_slot,
    previousIndex: row.previous_index,
    chatModels: row.chat_models,
    /** The model answers actually use: the chosen one, or the default. */
    effectiveChatModel: row.effective_chat_model,
    defaultChatModel: row.default_chat_model,
    embeddingModel: row.embedding_model,
    /** The embedding models the backend supports. */
    embeddingModels: row.embedding_models,
    chunkSize: row.chunk_size,
    chunkOverlap: row.chunk_overlap,
    updatedAt: row.updated_at,
  }));

export type AppSettings = z.output<typeof AppSettingsSchema>;

/** Only the fields being changed. `chatModel: null` goes back to the default model. */
export interface SettingsChanges {
  chatModel?: string | null;
  provider?: ProviderId;
  apiKey?: string;
  embeddingProvider?: ProviderId;
  embeddingSlot?: 'primary' | 'embedding';
  embeddingApiKey?: string;
  expectedUpdatedAt?: string;
  embeddingModel?: string;
  chunkSize?: number;
  chunkOverlap?: number;
}

export function getSettings(orgId: string, signal?: AbortSignal): Promise<AppSettings> {
  return request(`${orgBase(orgId)}/settings`, {method: 'GET'}, AppSettingsSchema, signal);
}

export function updateSettings(orgId: string, changes: SettingsChanges, signal?: AbortSignal): Promise<AppSettings> {
  // The backend forbids unknown fields and rejects null for everything but the chat model, so only the fields that are set are sent.
  const body: Record<string, string | number | null> = {};
  if (changes.provider !== undefined) body['provider'] = changes.provider;
  if (changes.embeddingProvider !== undefined) body['embedding_provider'] = changes.embeddingProvider;
  if (changes.embeddingSlot !== undefined) body['embedding_slot'] = changes.embeddingSlot;
  if (changes.embeddingApiKey !== undefined) body['embedding_api_key'] = changes.embeddingApiKey;
  if (changes.expectedUpdatedAt !== undefined) body['expected_updated_at'] = changes.expectedUpdatedAt;
  if (changes.apiKey !== undefined) body['api_key'] = changes.apiKey;
  if (changes.chatModel !== undefined) body['chat_model'] = changes.chatModel;
  if (changes.embeddingModel !== undefined) body['embedding_model'] = changes.embeddingModel;
  if (changes.chunkSize !== undefined) body['chunk_size'] = changes.chunkSize;
  if (changes.chunkOverlap !== undefined) body['chunk_overlap'] = changes.chunkOverlap;
  return request(`${orgBase(orgId)}/settings`, json('PATCH', body), AppSettingsSchema, signal);
}

export interface ConnectionTest {
  role: 'chat' | 'embedding';
  provider: ProviderId;
  slot: 'primary' | 'embedding';
  api_key?: string;
}

export function testModelKey(orgId: string | undefined, body: ConnectionTest, signal: AbortSignal) {
  const path = orgId ? `${orgBase(orgId)}/settings/test` : '/api/v1/auth/setup-test';
  return requestNoContent(path, json('POST', body), signal);
}
