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
  extract: 'Text extraction', api_get: 'API reads', api_write: 'API writes',
  discover: 'Data tool searches', inspect: 'Data tool details', run: 'Data tool runs',
};

/** Which work took the most attempts. The bars compare with the busiest operation. */
export function OperationBars({data, label, limit}: {data: Usage; label: string; limit?: number}) {
  const rows = data.operations.toSorted((a, b) => b.attempts - a.attempts);
  const peak = rows[0]?.attempts;
  return (
    <ul aria-label={label} className="max-h-48 space-y-3 overflow-auto text-xs">
      {rows.slice(0, limit).map(row => (
        <li key={row.label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-3">
          <span className="break-words first-letter:uppercase">{names[row.label] ?? row.label.replaceAll('_', ' ')}</span>
          <span aria-hidden className="h-2 overflow-hidden rounded-full bg-surface-alt">
            <span className="block h-full rounded-full bg-primary" style={{width: peak ? row.attempts / peak * 100 + '%' : '0%'}} />
          </span>
          <span className="min-w-6 text-right font-medium tabular-nums">{row.attempts}</span>
        </li>
      ))}
    </ul>
  );
}

/** Counts stay useful even when no provider or operator has supplied a price. */
export function AttemptChart({data}: {data: Usage}) {
  const [view, setView] = useState('operations');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-base font-semibold tabular-nums">{pluralize(data.total.attempts, 'attempt')}</span>
        <Select aria-label="View attempts" className="h-8 w-auto text-xs" value={view} onValueChange={setView}
          options={[{value: 'operations', label: 'By operation'}, {value: 'daily', label: 'By day'}]} />
      </div>
      {view === 'daily' ? (
        <DailyChart label="Attempts by day" rows={data.daily.map(row => attemptDay(row, data))} />
      ) : (
        <OperationBars data={data} label="Attempts by operation" />
      )}
    </div>
  );
}
