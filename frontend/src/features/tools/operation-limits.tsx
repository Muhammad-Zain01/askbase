import type {WebLimits, WebTool} from '@/lib/api/tools';
import {Select} from '@/ui/select';

type LimitControl = {key: keyof WebLimits; label: string};
const controls: Record<WebTool, LimitControl[]> = {
  search_web: [{key: 'search_results', label: 'Search results'}],
  search_news: [{key: 'news_results', label: 'News articles'}],
  scraper: [],
  map_site: [{key: 'map_links', label: 'Mapped links'}],
  crawl_site: [
    {key: 'crawl_pages', label: 'Crawl pages'},
    {key: 'crawl_depth', label: 'Link depth'},
  ],
  lookup_company: [],
  research_web: [
    {key: 'research_sources', label: 'Research sources'},
    {key: 'firecrawl_credits', label: 'Firecrawl credits'},
  ],
};

export function OperationLimits({capability, provider, limits, maxima, change, busy}: {
  capability: WebTool;
  provider: string;
  limits: WebLimits;
  maxima: WebLimits;
  change: (value: WebLimits) => void;
  busy: boolean;
}) {
  const visible = controls[capability].filter(({key}) => key !== 'firecrawl_credits' || provider === 'firecrawl');
  if (!visible.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 pl-7">
      {visible.map(({key, label}) => (
        <div key={key} className="flex items-center gap-2">
          <label htmlFor={key} className="text-xs text-muted">{label}</label>
          <Select id={key} className="h-8 w-16" disabled={busy} value={String(limits[key])}
            options={Array.from({length: maxima[key]}, (_, i) => ({value: String(i + 1), label: String(i + 1)}))}
            onValueChange={(value) => change({...limits, [key]: Number(value)})} />
        </div>
      ))}
    </div>
  );
}
