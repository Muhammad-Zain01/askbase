import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const WebToolSchema = z.enum(['search_web', 'search_news', 'scraper', 'map_site', 'crawl_site', 'research_web']);
export type WebTool = z.infer<typeof WebToolSchema>;
const LimitsSchema = z.object({
  search_results: z.number().int().min(1),
  news_results: z.number().int().min(1),
  map_links: z.number().int().min(1),
  crawl_pages: z.number().int().min(1),
  crawl_depth: z.number().int().min(1),
  research_sources: z.number().int().min(1),
  firecrawl_credits: z.number().int().min(1),
});
export type WebLimits = z.infer<typeof LimitsSchema>;

const IntegrationSchema = z.object({
  id: z.string(),
  name: z.string(),
  connected: z.boolean(),
  verified: z.boolean(),
  limits: LimitsSchema,
  maxima: LimitsSchema,
  max_calls: z.number().int().positive(),
  saved_capabilities: z.array(WebToolSchema),
  origins: z.array(z.string()),
  restrict_websites: z.boolean(),
  tested_at: z.string().nullable(),
});
/** New secrets for an existing connection: a gateway or MCP token, or a Custom API's secret headers. Write only. */
export type CredentialsInput = {token: string} | {headers: Record<string, string>};

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type Method = (typeof METHODS)[number];

const SourceSchema = z.object({
  name: z.string(), description: z.string(), parameters: z.record(z.string(), z.unknown()),
  digest: z.string(), reason: z.string(), fields: z.array(z.string()),
  effect: z.enum(['read', 'write', 'unknown', 'destructive', 'unsupported']),
  request: z.record(z.string(), z.unknown()).nullish(),
});
export type RemoteSource = z.infer<typeof SourceSchema>;
const ConnectorSchema = z.object({
  sources: z.array(SourceSchema).optional(), inventory_id: z.string().nullish(),
  id: z.string(), name: z.string(), revision: z.string(), url: z.string(),
  kind: z.enum(['api', 'mcp']), suspended: z.boolean().optional(), fields: z.array(z.string()),
  /** The names of a Custom API's secret headers. Their values are never returned. */
  headers: z.array(z.string()),
  tools: z.array(z.object({
    label: z.string().nullish(), effect: z.enum(['read', 'write']).nullish(), action: z.string().nullish(),
    channels: z.array(z.string()).optional(), members: z.boolean().optional(),
    held: z.boolean().optional(), destination: z.string().nullish(),
    review: z.string().nullish(), stale: z.boolean().optional(),
    instructions: z.string().max(400).optional(),
    name: z.string(), method: z.enum(METHODS).nullable(), description: z.string(), model_name: z.string(), enabled: z.boolean(), changed: z.boolean(),
    parameters: z.record(z.string(), z.unknown()),
  })),
});
const ResultSchema = z.object({
  connector: ConnectorSchema,
  preview: z.record(z.string(), z.union([z.string(), z.boolean(), z.number()])).nullable(),
});
export type Connector = z.infer<typeof ConnectorSchema>;
export type ParameterType = 'integer' | 'number' | 'string' | 'boolean';
export type ConnectorInput = {name: string; url: string; shared: boolean} & (
  | {kind: 'mcp'; token?: string; headers?: Record<string, string>; preview?: string}
  | {kind: 'api'; method: Method; description: string; fields: string[]; parameters: Record<string, ParameterType>;
      /** Where each parameter goes. One named in the URL as `{name}` is in the path and in neither list. */
      query: string[]; body: string[]; sample: Record<string, string | number | boolean>; headers: Record<string, string>}
);

const Catalog = z.object({
  descriptions: z.record(z.string(), z.string()).optional(),
  instructions: z.record(z.string(), z.string().max(400)).optional(),
  knowledge_enabled: z.boolean(),
  web_enabled: z.boolean(),
  python_tools: z.array(z.object({name: z.string(), label: z.string(), description: z.string(), enabled: z.boolean()})),
  connectors: z.array(ConnectorSchema),
  integrations: z.array(IntegrationSchema),
  workspace_activity: z.boolean(),
  visitor_activity: z.boolean(),
  scraper: z.string().nullable(),
  search_web: z.string().nullable(),
  search_news: z.string().nullable(),
  map_site: z.string().nullable(),
  crawl_site: z.string().nullable(),
  research_web: z.string().nullable(),
  web_call_limit: z.number().int().positive(),
});
export type Integration = z.infer<typeof IntegrationSchema>;
export type ToolCatalog = z.infer<typeof Catalog>;
export type Policy = Omit<ToolCatalog, 'descriptions' | 'instructions' | 'integrations' | 'connectors' | 'python_tools' | 'knowledge_enabled' | 'web_enabled'> & {limits: WebLimits};
const path = (org: string, provider: string) => `${orgBase(org)}/settings/integrations/${encodeURIComponent(provider)}`;

export const getTools = (org: string, signal?: AbortSignal) => request(`${orgBase(org)}/tools`, {}, Catalog, signal);
export const updateTools = (org: string, change: Partial<Policy>) => requestNoContent(`${orgBase(org)}/tools`, json('PATCH', change));
export const connect = (org: string, provider: string, key: string, sites: Pick<Integration, 'origins' | 'restrict_websites'>) =>
  requestNoContent(path(org, provider), json('POST', {api_key: key.trim() || undefined, ...sites}));
export const disconnect = (org: string, provider: string) => requestNoContent(path(org, provider), {method: 'DELETE'});
export const usesQuery = (tool: WebTool) => ['search_web', 'search_news', 'research_web'].includes(tool);
export const testConnection = (org: string, provider: string, value: string, capability: WebTool = 'scraper') =>
  requestNoContent(path(org, provider) + '/test', json('POST', {capability, [usesQuery(capability) ? 'query' : 'url']: value}));

export const connectors = (org: string) => orgBase(org) + '/tools/connectors';
export function saveInstructions(org: string, name: string, text: string, connector?: Pick<Connector, 'id' | 'revision'>) {
  const base = connector ? connectors(org) + '/' + encodeURIComponent(connector.id) : orgBase(org) + '/tools';
  return requestNoContent(base + '/instructions', json('PUT', {name, text, revision: connector?.revision}));
}
export const probeMcp = (org: string, body: ConnectorInput) =>
  request(connectors(org) + '/test', json('POST', body), z.object({preview: z.string(), sources: z.array(SourceSchema)}));
export const suspendConnector = (org: string, item: Connector) =>
  requestNoContent(connectors(org) + '/' + encodeURIComponent(item.id) + '/access',
    json('PUT', {revision: item.revision, suspended: !item.suspended}));
export const addConnector = (org: string, body: ConnectorInput) =>
  request(connectors(org), json('POST', body), ResultSchema);
export const refreshConnector = (org: string, id: string) =>
  requestNoContent(connectors(org) + '/' + encodeURIComponent(id) + '/refresh', {method: 'POST'});
export const replaceCredentials = (org: string, id: string, body: CredentialsInput) =>
  requestNoContent(connectors(org) + '/' + encodeURIComponent(id) + '/credentials', json('PUT', body));
export const removeConnector = (org: string, id: string) =>
  requestNoContent(connectors(org) + '/' + encodeURIComponent(id), {method: 'DELETE'});
export const approveChangedTool = (org: string, connector: Connector, name: string) =>
  requestNoContent(connectors(org) + '/' + encodeURIComponent(connector.id),
    json('PATCH', {name, enabled: true, reviewed: true, revision: connector.revision}));
export const switchTool = (org: string, name: string, enabled: boolean, connector?: Connector) =>
  connector
    ? requestNoContent(connectors(org) + '/' + encodeURIComponent(connector.id), json('PATCH', {name, enabled, revision: connector.revision}))
    : requestNoContent(orgBase(org) + '/tools/switch', json('PATCH', {name, enabled}));
