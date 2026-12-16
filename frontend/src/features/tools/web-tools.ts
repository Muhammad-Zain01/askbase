import {BookOpenText, Globe, Network, Newspaper, ScanSearch, Search, type LucideIcon} from 'lucide-react';
import type {Integration, ToolCatalog, WebLimits, WebTool} from '@/lib/api/tools';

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
  return provider.verified ? 'Verified' : provider.connected ? 'Needs test' : 'Not connected';
}

export function newsUnavailable(provider: Integration) {
  return provider.id === 'contextdev' && provider.restrict_websites && provider.origins.length > 3;
}

// Write every switch together so a provider change never leaves a disabled capability assigned.
export function webAssignments(provider: string, enabled: WebTool[]) {
  return Object.fromEntries(capabilities.map(({id}) => [id, enabled.includes(id) ? provider : null])) as Record<WebTool, string | null>;
}

export interface Draft {
  switches: WebTool[];
  limits: WebLimits;
}

export function providerDraft(catalog: ToolCatalog, provider: Integration): Draft {
  const active = activeCapabilities(catalog).filter(({id}) => catalog[id] === provider.id);
  const saved = provider.saved_capabilities;
  return {
    switches: active.length ? active.map(({id}) => id) : saved.length ? saved : ['search_web', 'search_news', 'scraper'],
    limits: provider.limits,
  };
}
