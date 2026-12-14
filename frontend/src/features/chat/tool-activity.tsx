import type {Activity} from '@/lib/api/agent-stream';
import {Check, LoaderCircle, X} from 'lucide-react';

const labels: Record<string, string> = {
  knowledge: 'Search knowledge',
  retrieve_knowledge: 'Search knowledge',
  search_web: 'Search web',
  search_news: 'Search news',
  scrape_page: 'Read web page',
  map_site: 'Map website',
  crawl_site: 'Crawl website',
  research_web: 'Research web',
};

export function ToolActivity({items = []}: {items?: Activity[]}) {
  if (!items.length) return null;
  const rows = items.map((item) => {
    const running = item.status === 'running';
    const Icon = running ? LoaderCircle : item.status === 'complete' ? Check : X;
    const label = item.input.label ?? labels[item.name] ?? 'Tool';
    return (
      <div key={item.toolCallId} className="flex items-start gap-2 py-1 text-xs text-muted">
        <Icon aria-hidden className={running ? 'size-3.5 animate-spin' : 'size-3.5'} />
        <div className="min-w-0">
          <span className="font-medium">
            {label}{item.input.provider && ` · ${item.input.provider}`} · {item.status}
          </span>
          {item.count !== undefined ? (
            <span>
              {' '}
              · {item.count} {item.count === 1 ? 'result' : 'results'}
            </span>
          ) : null}
          {item.elapsed !== undefined ? <span className="tabular-nums"> · {item.elapsed} ms</span> : null}
          {item.input.query ? <div className="break-words">{item.input.query}</div> : null}
        </div>
      </div>
    );
  });
  return <div className="my-2" role="status">{rows}</div>;
}
