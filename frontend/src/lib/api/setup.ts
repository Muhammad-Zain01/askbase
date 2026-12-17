import {z} from 'zod';
import {request} from './http';

export const ProviderIdSchema = z.enum(['openrouter', 'openai', 'anthropic', 'gemini']);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

const ProviderOptionSchema = z.object({
  id: ProviderIdSchema,
  name: z.string(),
  roles: z.array(z.enum(['chat', 'embedding', 'generator', 'judge'])),
  chat_models: z.tuple([z.string()], z.string()),
});

const SetupOptionsSchema = z.object({
  providers: z.tuple([ProviderOptionSchema], ProviderOptionSchema),
  embedding_models: z.tuple([z.string()], z.string()),
  chunk_size: z.number().int(),
  chunk_overlap: z.number().int(),
});

export type SetupOptions = z.infer<typeof SetupOptionsSchema>;

export function needsEvaluationKey(options: SetupOptions, id: ProviderId) {
  return !options.providers.find((item) => item.id === id)?.roles.includes('generator');
}

export interface OrganizationSetup {
  name: string;
  settings: {
    provider: ProviderId;
    api_key: string;
    embedding_provider: ProviderId;
    embedding_slot: 'primary' | 'embedding';
    embedding_api_key?: string;
    chat_model: string;
    embedding_model: string;
    chunk_size: number;
    chunk_overlap: number;
  };
}

export const getSetupOptions = (signal?: AbortSignal) => request('/api/v1/auth/setup-options', {}, SetupOptionsSchema, signal);
