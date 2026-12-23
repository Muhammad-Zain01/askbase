import {BookOpenText, Globe, Network, Newspaper, ScanSearch, Search, type LucideIcon} from 'lucide-react';
import type {Integration, ToolCatalog, WebTool} from '@/lib/api/tools';

export const capabilities: {id: WebTool; name: string; detail: string; icon: LucideIcon}[] = [
  {id: 'search_web', name: 'General search', detail: 'Find public sources by topic without a URL.', icon: Search},
  {id: 'search_news', name: 'News search', detail: 'Find recent articles and headlines.', icon: Newspaper},
  {id: 'scraper', name: 'Page reading', detail: 'Open a link or search result. Also enables single-page imports.', icon: Globe},
  {id: 'map_site', name: 'Website mapping', detail: 'Discover links on the supplied site.', icon: Network},
  {id: 'crawl_site', name: 'Website crawling', detail: 'Read pages on the same site. Depth counts links from the starting page.', icon: BookOpenText},
  {id: 'research_web', name: 'Web research', detail: 'Request sourced findings for in-depth questions.', icon: ScanSearch},
];

export function activeCapabilities(catalog: ToolCatalog) {
  return capabilities.filter(({id}) => catalog[id] !== null);
}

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
