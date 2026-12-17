import {z} from 'zod';
import {json, orgBase, request} from './http';

const AssistantSchema = z
  .object({
    instructions: z.string(),
    chat_model: z.string().nullable(),
    effective_chat_model: z.string(),
    top_k: z.number().int(),
    show_sources: z.boolean(),
    history_retention_days: z.number().int(),
    updated_at: z.string(),
  })
  .transform((row) => ({
    instructions: row.instructions,
    /** The model chosen for the assistant, or null to answer with the organization's model. */
    chatModel: row.chat_model,
    effectiveChatModel: row.effective_chat_model,
    topK: row.top_k,
    showSources: row.show_sources,
    /** How long visitor questions and answers are kept. */
    historyRetentionDays: row.history_retention_days,
    updatedAt: row.updated_at,
  }));

export type Assistant = z.output<typeof AssistantSchema>;

/** What can be changed. `chatModel: null` goes back to the organization's model. */
export interface AssistantChanges {
  instructions?: string;
  chatModel?: string | null;
  topK?: number;
  showSources?: boolean;
  historyRetentionDays?: number;
}

export const MAX_INSTRUCTIONS = 2000;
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
    show_sources: changes.showSources,
    history_retention_days: changes.historyRetentionDays,
  };
  return request(base(orgId), json('PATCH', body), AssistantSchema);
}
