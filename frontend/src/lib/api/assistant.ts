import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const AssistantSchema = z
  .object({
    instructions: z.string(),
    chat_model: z.string().nullable(),
    effective_chat_model: z.string(),
    top_k: z.number().int(),
    published: z.boolean(),
    show_sources: z.boolean(),
    allowed_origins: z.array(z.string()),
    history_retention_days: z.number().int(),
    live_release: z.number().int().positive().nullable(),
    updated_at: z.string(),
  })
  .transform((row) => ({
    instructions: row.instructions,
    /** The model chosen for the assistant, or null to answer with the organization's model. */
    chatModel: row.chat_model,
    effectiveChatModel: row.effective_chat_model,
    topK: row.top_k,
    /** True while the hosted page, the widget and the response endpoint are on. */
    published: row.published,
    showSources: row.show_sources,
    allowedOrigins: row.allowed_origins,
    /** How long visitor questions and answers are kept. */
    historyRetentionDays: row.history_retention_days,
    /** The release visitors are answered from, or null while nothing is published. */
    liveRelease: row.live_release,
    updatedAt: row.updated_at,
  }));

export type Assistant = z.output<typeof AssistantSchema>;

/** What can be changed. `chatModel: null` goes back to the organization's model. */
export interface AssistantChanges {
  instructions?: string;
  chatModel?: string | null;
  topK?: number;
  published?: boolean;
  showSources?: boolean;
  allowedOrigins?: string[];
  historyRetentionDays?: number;
}

const ApiKeySchema = z
  .object({id: z.string(), name: z.string(), prefix: z.string(), created_at: z.string()})
  .transform((row) => ({id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at}));

const CreatedKeySchema = z
  .object({id: z.string(), name: z.string(), prefix: z.string(), created_at: z.string(), key: z.string()})
  .transform((row) => ({id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at, key: row.key}));

export type ApiKey = z.output<typeof ApiKeySchema>;
/** A key just created. `key` is the only copy there will ever be. */
export type CreatedApiKey = z.output<typeof CreatedKeySchema>;

export const MAX_INSTRUCTIONS = 2000;
export const MAX_KEY_NAME = 80;
export const MAX_ORIGINS = 20;
export const RETENTION_MIN = 1;
export const RETENTION_MAX = 3650;
export const TOP_K_MIN = 1;
export const TOP_K_MAX = 20;

const base = (orgId: string) => `${orgBase(orgId)}/assistant`;

export const getAssistant = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, AssistantSchema, signal);

export function updateAssistant(orgId: string, changes: AssistantChanges): Promise<Assistant> {
  const body = {
    instructions: changes.instructions,
    chat_model: changes.chatModel,
    top_k: changes.topK,
    published: changes.published,
    show_sources: changes.showSources,
    allowed_origins: changes.allowedOrigins,
    history_retention_days: changes.historyRetentionDays,
  };
  return request(base(orgId), json('PATCH', body), AssistantSchema);
}

export const listApiKeys = (orgId: string, signal?: AbortSignal) => request(`${base(orgId)}/keys`, {}, z.array(ApiKeySchema), signal);

export const createApiKey = (orgId: string, name: string) => request(`${base(orgId)}/keys`, json('POST', {name}), CreatedKeySchema);

export const deleteApiKey = (orgId: string, keyId: string) => requestNoContent(`${base(orgId)}/keys/${encodeURIComponent(keyId)}`, {method: 'DELETE'});
