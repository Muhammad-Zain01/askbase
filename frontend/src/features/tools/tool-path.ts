import type {Connector} from '@/lib/api/tools';

/** The address of each tool's own page. */
export const KNOWLEDGE_PATH = '/tools/knowledge-retrieval';
export const WEB_SEARCH_PATH = '/tools/web-search';

/** A connection's page: The kind is part of the address for each remote connection. */
export const connectorPath = (connector: Pick<Connector, 'id' | 'kind'>, operation?: string) =>
  `/tools/${connector.kind === 'api' ? 'custom-api' : connector.kind}/${encodeURIComponent(connector.id)}` +
  (connector.kind === 'supabase' && operation ? '?tool=' + encodeURIComponent(operation) : '');

/** The web search page with one provider chosen, for links that start from a provider (Settings → Integrations). */
export const webSearchPath = (provider: string) => `${WEB_SEARCH_PATH}?integration=${encodeURIComponent(provider)}`;
