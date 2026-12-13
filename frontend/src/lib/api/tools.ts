import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const IntegrationSchema = z.object({
  id: z.string(),
  name: z.string(),
  connected: z.boolean(),
  verified: z.boolean(),
  origins: z.array(z.string()),
  tested_at: z.string().nullable(),
});
const Catalog = z.object({
  integrations: z.array(IntegrationSchema),
  workspace_activity: z.boolean(),
  visitor_activity: z.boolean(),
  scraper: z.string().nullable(),
});
export type Integration = z.infer<typeof IntegrationSchema>;
export type Policy = Omit<z.infer<typeof Catalog>, 'integrations'>;
const path = (org: string, provider: string) => `${orgBase(org)}/settings/integrations/${encodeURIComponent(provider)}`;

export const getTools = (org: string, signal?: AbortSignal) => request(`${orgBase(org)}/tools`, {}, Catalog, signal);
export const updateTools = (org: string, change: Partial<Policy>) => requestNoContent(`${orgBase(org)}/tools`, json('PATCH', change));
export const connect = (org: string, provider: string, key: string, origins: string[]) =>
  requestNoContent(path(org, provider), json('POST', {api_key: key.trim() || undefined, origins}));
export const disconnect = (org: string, provider: string) => requestNoContent(path(org, provider), {method: 'DELETE'});
export const testConnection = (org: string, provider: string, url: string) => requestNoContent(path(org, provider) + '/test', json('POST', {url}));
