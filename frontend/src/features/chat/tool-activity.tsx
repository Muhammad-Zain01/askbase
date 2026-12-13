import type {Activity} from '@/lib/api/agent-stream';
import {Check, LoaderCircle, X} from 'lucide-react';

export function ToolActivity({items = []}: {items?: Activity[]}) {
  if (!items.length) return null;
  const rows = items.map((item) => {
    const running = item.status === 'running';
    const Icon = running ? LoaderCircle : item.status === 'complete' ? Check : X;
    const label = item.name === 'scrape_page' ? 'Read web page' : 'Search knowledge';
    return (
      <div key={item.toolCallId} className="flex items-start gap-2 py-1 text-xs text-muted">
        <Icon aria-hidden className={running ? 'size-3.5 animate-spin' : 'size-3.5'} />
        <div className="min-w-0">
          <span className="font-medium">
            {label} · {item.status}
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
  return (
    <div className="my-2" role="status">
      {items.length > 1 ? (
        <details>
          <summary className="cursor-pointer text-xs text-muted">
            {items.length} tool calls · {items.at(-1)?.status}
          </summary>
          {rows}
        </details>
      ) : (
        rows
      )}
    </div>
  );
}
