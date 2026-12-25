import type {WebLimits, WebTool} from '@/lib/api/tools';
import {Select} from '@/ui/select';

type LimitControl = {key: keyof WebLimits; label: string; text: (value: number) => string};
const count = (one: string) => (value: number) => `${value} ${value === 1 ? one : one + 's'}`;
const controls: Record<WebTool, LimitControl[]> = {
  search_web: [{key: 'search_results', label: 'Search results', text: count('result')}],
  search_news: [{key: 'news_results', label: 'News articles', text: count('article')}],
  scraper: [],
  map_site: [{key: 'map_links', label: 'Mapped links', text: count('link')}],
  crawl_site: [
    {key: 'crawl_pages', label: 'Crawl pages', text: count('page')},
    {key: 'crawl_depth', label: 'Link depth', text: (value) => `Depth ${value}`},
  ],
  lookup_company: [],
  research_web: [
    {key: 'research_sources', label: 'Research sources', text: count('source')},
    {key: 'firecrawl_credits', label: 'Firecrawl credits', text: count('credit')},
  ],
};

/** The limits of one web tool. Each value says what it counts, so it needs no label beside it. */
export function OperationLimits({capability, provider, limits, maxima, change, busy}: {
  capability: WebTool;
  provider: string;
  limits: WebLimits;
  maxima: WebLimits;
  change: (value: WebLimits) => void;
  busy: boolean;
}) {
  return controls[capability].filter(({key}) => key !== 'firecrawl_credits' || provider === 'firecrawl').map(({key, label, text}) => (
    <Select key={key} aria-label={label} className="h-8 w-auto" disabled={busy} value={String(limits[key])}
      options={Array.from({length: maxima[key]}, (_, i) => ({value: String(i + 1), label: text(i + 1)}))}
      onValueChange={(value) => change({...limits, [key]: Number(value)})} />
  ));
}
