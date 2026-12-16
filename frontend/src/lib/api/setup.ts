import {z} from 'zod';
import {request} from './http';

export const SearchModeSchema = z.enum(['semantic', 'hybrid']);
export type SearchMode = z.infer<typeof SearchModeSchema>;

export const ProviderIdSchema = z.enum(['openrouter', 'openai']);
export type ProviderId = z.infer<typeof ProviderIdSchema>;

const ProviderOptionSchema = z.object({
  id: ProviderIdSchema,
  name: z.string(),
  chat_models: z.tuple([z.string()], z.string()),
});

const SetupOptionsSchema = z.object({
  providers: z.tuple([ProviderOptionSchema], ProviderOptionSchema),
  embedding_models: z.tuple([z.string()], z.string()),
  chunk_size: z.number().int(),
  chunk_overlap: z.number().int(),
});

export type SetupOptions = z.infer<typeof SetupOptionsSchema>;

export interface OrganizationSetup {
  name: string;
  settings: {
    provider: ProviderId;
    api_key: string;
    chat_model: string;
    embedding_model: string;
    chunk_size: number;
    chunk_overlap: number;
    search_mode: SearchMode;
  };
}

export const getSetupOptions = (signal?: AbortSignal) => request('/api/v1/auth/setup-options', {}, SetupOptionsSchema, signal);
