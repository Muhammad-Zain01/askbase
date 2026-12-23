import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const WebToolSchema = z.enum(['search_web', 'search_news', 'scraper', 'map_site', 'crawl_site', 'research_web', 'lookup_company']);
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
  /** The web tools this app offers. */
  tools: z.array(WebToolSchema),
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
/** New secrets for an existing connection: a Custom API's secret headers. Write only. */
export type CredentialsInput = {headers: Record<string, string>};

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type Method = (typeof METHODS)[number];

const ConnectorSchema = z.object({
  id: z.string(), name: z.string(), revision: z.string(), url: z.string(),
  /** A Custom API, or the app whose own tools these are. */
  kind: z.enum(['api', 'twenty', 'monid']), fields: z.array(z.string()),
  /** The names of a Custom API's secret headers. Their values are never returned. */
  headers: z.array(z.string()),
  query: z.array(z.string()), body: z.array(z.string()),
  /** Tools a newer release has for this app. Testing the connection lists them. */
  new_tools: z.number().int().optional(),
  tools: z.array(z.object({
    channels: z.array(z.string()).optional(), members: z.boolean().optional(),
    held: z.boolean().optional(), destination: z.string().nullish(),
    review: z.string().nullish(), stale: z.boolean().optional(),
    instructions: z.string().max(400).optional(),
    name: z.string(), method: z.enum(METHODS).nullable(), description: z.string(), model_name: z.string(), enabled: z.boolean(), changed: z.boolean(),
    parameters: z.record(z.string(), z.unknown()),
    /** Set for an app's tools: what people see, the kind of record, who can use it and whether visitors may. */
    label: z.string().nullish(), group: z.string().nullish(), audience: z.enum(['workspace', 'optional', 'draft']).nullish(), visitors: z.boolean().optional(),
  })),
});
const ResultSchema = z.object({
  connector: ConnectorSchema,
  preview: z.unknown(),
});
export type Connector = z.infer<typeof ConnectorSchema>;
export type ParameterType = 'integer' | 'number' | 'string' | 'boolean';
export type ConnectorInput = {name: string; url: string; shared: boolean} & (
  | {kind: 'api'; method: Method; description: string; fields: string[]; parameters: Record<string, ParameterType>;
      /** Where each parameter goes. One named in the URL as `{name}` is in the path and in neither list. */
      query: string[]; body: string[]; optional?: string[]; sample: Record<string, string | number | boolean>; headers: Record<string, string>}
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
  lookup_company: z.string().nullable(),
  web_call_limit: z.number().int().positive(),
});
export type Integration = z.infer<typeof IntegrationSchema>;
export type ToolCatalog = z.infer<typeof Catalog>;
export type Policy = Omit<ToolCatalog, 'descriptions' | 'instructions' | 'integrations' | 'connectors' | 'python_tools' | 'knowledge_enabled' | 'web_enabled'> & {
  /** Limits belong to one app, so they are sent with its id. */
  limits: WebLimits; provider: string;
};
const path = (org: string, provider: string) => `${orgBase(org)}/settings/integrations/${encodeURIComponent(provider)}`;

export const getTools = (org: string, signal?: AbortSignal) => request(`${orgBase(org)}/tools`, {}, Catalog, signal);
export const updateTools = (org: string, change: Partial<Policy>) => requestNoContent(`${orgBase(org)}/tools`, json('PATCH', change));
export const connect = (org: string, provider: string, key: string, sites: Pick<Integration, 'origins' | 'restrict_websites'>) =>
  requestNoContent(path(org, provider), json('POST', {api_key: key.trim() || undefined, ...sites}));
export const disconnect = (org: string, provider: string) => requestNoContent(path(org, provider), {method: 'DELETE'});
export const usesQuery = (tool: WebTool) => ['search_web', 'search_news', 'research_web', 'lookup_company'].includes(tool);
export const testConnection = (org: string, provider: string, value: string, capability: WebTool = 'scraper') =>
  requestNoContent(path(org, provider) + '/test', json('POST', {capability, [usesQuery(capability) ? 'query' : 'url']: value}));

export const connectors = (org: string) => orgBase(org) + '/tools/connectors';
export function saveInstructions(org: string, name: string, text: string, connector?: Pick<Connector, 'id' | 'revision'>) {
  const base = connector ? connectors(org) + '/' + encodeURIComponent(connector.id) : orgBase(org) + '/tools';
  return requestNoContent(base + '/instructions', json('PUT', {name, text, revision: connector?.revision}));
}

export const addConnector = (org: string, body: ConnectorInput) =>
  request(connectors(org), json('POST', body), ResultSchema);
export type ConnectorUpdate = Omit<ConnectorInput, 'sample'> & {revision: string; keep: string[]};
export const updateConnector = (org: string, id: string, body: ConnectorUpdate) =>
  request(connectors(org) + '/' + encodeURIComponent(id), json('PUT', body), ConnectorSchema);
const TestSchema = z.object({sent: z.unknown(), status: z.number(), reply: z.unknown(), shared: z.unknown(), problem: z.string().nullable()});
export type TestResult = z.infer<typeof TestSchema>;
export const testConnector = (org: string, id: string, args: Record<string, string | number | boolean>, name?: string) =>
  request(connectors(org) + '/' + encodeURIComponent(id) + '/test', json('POST', {args, name}), TestSchema);

/** Which kinds of record an app's key can read. */
const ReachSchema = z.object({reach: z.record(z.string(), z.boolean())});
export type Reach = z.infer<typeof ReachSchema>['reach'];
const appUrl = (org: string, app: string) => orgBase(org) + '/tools/apps/' + encodeURIComponent(app);
/** Connects an app, or gives a connected one a new address and key. One with a fixed address takes the key alone. The
 * server tests the key before it saves anything. */
export const connectApp = async (org: string, app: string, body: {url?: string; api_key: string}, replace: boolean) =>
  ReachSchema.parse((await request(appUrl(org, app), json(replace ? 'PUT' : 'POST', body), ResultSchema)).preview).reach;
export const checkApp = async (org: string, app: string) =>
  (await request(appUrl(org, app) + '/test', {method: 'POST'}, ReachSchema)).reach;
export const allowVisitors = (org: string, connector: Connector, name: string, allowed: boolean) =>
  requestNoContent(connectors(org) + '/' + encodeURIComponent(connector.id) + '/visitors', json('PATCH', {name, allowed, revision: connector.revision}));
const OutputSchema = z.object({results: z.unknown()});
export const testKnowledge = (org: string, query: string) =>
  request(`${orgBase(org)}/tools/knowledge/test`, json('POST', {query}), OutputSchema);
export const testWebTool = (org: string, provider: string, capability: WebTool, value: string) =>
  request(`${orgBase(org)}/tools/web/test`, json('POST', {provider, capability, value}), OutputSchema);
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
