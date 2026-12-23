import {BookOpenText, Building2, Globe, Network, Newspaper, ScanSearch, Search, type LucideIcon} from 'lucide-react';
import type {Integration, ToolCatalog, WebTool} from '@/lib/api/tools';

export const capabilities: {id: WebTool; name: string; detail: string; icon: LucideIcon}[] = [
  {id: 'search_web', name: 'General search', detail: 'Find public sources by topic without a URL.', icon: Search},
  {id: 'search_news', name: 'News search', detail: 'Find recent articles and headlines.', icon: Newspaper},
  {id: 'scraper', name: 'Page reading', detail: 'Open a link or search result. Also enables single-page imports.', icon: Globe},
  {id: 'map_site', name: 'Website mapping', detail: 'Discover links on the supplied site.', icon: Network},
  {id: 'crawl_site', name: 'Website crawling', detail: 'Read pages on the same site. Depth counts links from the starting page.', icon: BookOpenText},
  {id: 'research_web', name: 'Web research', detail: 'Request sourced findings for in-depth questions.', icon: ScanSearch},
  {id: 'lookup_company', name: 'Company lookup', detail: 'Get a company’s description, industry and links from its domain.', icon: Building2},
];

/** The web tools one app offers, in the shared order. */
export const appTools = (provider: Integration) => capabilities.filter(({id}) => provider.tools.includes(id));

/** What a test needs for each tool that takes text instead of an address. */
export const testInput = (tool: WebTool) => tool === 'lookup_company'
  ? {label: 'Company domain', placeholder: 'example.com'} : {label: 'Test query', placeholder: 'Open source software'};

export function activeCapabilities(catalog: ToolCatalog) {
  return capabilities.filter(({id}) => catalog[id] !== null);
}

/** The tools an app serves now. */
export const servedTools = (catalog: ToolCatalog, provider: Integration) => provider.tools.filter((id) => catalog[id] === provider.id);

export function connectionStatus(provider: Integration) {
  return provider.verified ? 'Connected' : provider.connected ? 'Needs test' : 'Not connected';
}

export function newsUnavailable(provider: Integration) {
  return provider.id === 'contextdev' && provider.restrict_websites && provider.origins.length > 3;
}

/** The usual tools of an app: the ones it served last, or search and page reading. One that another app serves is left alone. */
export function usualTools(catalog: ToolCatalog, provider: Integration): WebTool[] {
  const usual: WebTool[] = provider.saved_capabilities.length ? provider.saved_capabilities : ['search_web', 'search_news', 'scraper'];
  return usual.filter((id) => catalog[id] === null && !(id === 'search_news' && newsUnavailable(provider)));
}

/** The change that gives each of these capabilities to one app, or to none. The others keep the app they have. */
export const assign = (tools: WebTool[], provider: string | null): Partial<Record<WebTool, string | null>> =>
  Object.fromEntries(tools.map((id) => [id, provider]));
