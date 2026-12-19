import {useState} from 'react';
import type {Usage} from '@/lib/api/usage';
import {pluralize} from '@/lib/format';
import {Select} from '@/ui/select';
import {DailyChart} from './daily-chart';
import {attemptDay} from './usage-days';

const names: Record<string, string> = {
  answer: 'Answering', embed_query: 'Embedding questions', embed_document: 'Embedding documents',
  embed_generation: 'Embedding test data', generate: 'Generating questions', review: 'Reviewing questions',
  judge: 'Scoring answers', vector_search: 'Knowledge searches', vector_write: 'Index writes',
  extract: 'Text extraction', api_get: 'API reads', api_write: 'API writes', mcp_call: 'MCP calls',
  supabase_check: 'Supabase checks', supabase_read: 'Supabase reads', supabase_write: 'Supabase writes',
  mcp_discover: 'MCP discovery',
};

/** Counts stay useful even when no provider or operator has supplied a price. */
export function AttemptChart({data}: {data: Usage}) {
  const [view, setView] = useState('operations');
  const rows = data.operations.toSorted((a, b) => b.attempts - a.attempts);
  const peak = rows[0]?.attempts;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-base font-semibold tabular-nums">{pluralize(data.total.attempts, 'attempt')}</span>
          <span className="ml-2 text-xs text-muted">{data.total.local} local</span>
        </div>
        <Select aria-label="View attempts" className="h-8 w-auto text-xs" value={view} onValueChange={setView}
          options={[{value: 'operations', label: 'By operation'}, {value: 'daily', label: 'By day'}]} />
      </div>
      {view === 'daily' ? (
        <DailyChart label="Attempts by day" rows={data.daily.map(row => attemptDay(row, data))} />
      ) : (
        <ul aria-label="Attempts by operation" className="max-h-48 space-y-3 overflow-auto text-xs">
          {rows.map(row => (
            <li key={row.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] items-center gap-3">
              <span className="break-words first-letter:uppercase">{names[row.label] ?? row.label.replaceAll('_', ' ')}</span>
              <span aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-alt">
                <span className="block h-full rounded-full bg-primary" style={{width: peak ? row.attempts / peak * 100 + '%' : '0%'}} />
              </span>
              <span className="min-w-6 text-right font-medium tabular-nums">{row.attempts}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
