import {useEffect, useRef} from 'react';
import type {Target, testSpec, Value} from '@/lib/api/supabase';
import {Badge} from '@/ui/badge';

export type TestResult = Awaited<ReturnType<typeof testSpec>>;

const comparisons: Record<string, string> = {eq: 'equals', gt: 'greater than', gte: 'at least', lt: 'less than', lte: 'at most'};

function Values({values}: {values: Record<string, Value | null>}) {
  return <dl className="divide-y divide-border">
    {Object.entries(values).map(([key, value]) => (
      <div key={key} className="grid grid-cols-[2fr_3fr] gap-3 py-1.5">
        <dt className="text-muted">{key}</dt>
        <dd className="whitespace-pre-wrap">{value === null ? 'No value' : value === '' ? 'Empty text' : String(value)}</dd>
      </div>
    ))}
  </dl>;
}

export function SupabaseResult({target, result}: {target: Target; result: TestResult}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({preventScroll: true});
    title.current?.scrollIntoView({block: 'start'});
  }, [result]);
  const write = 'preview' in result;
  const count = write ? 0 : target.action === 'count' ? result.rows[0]?.count : result.rows.length;
  const match = count === 0 ? 'No matching records' : count === 1 ? '1 matching record' : `${count} matching records`;
  const action = target.action === 'insert' ? 'Add a record to' : target.action === 'update' ? 'Update a record in' : 'Run the function';
  return (
    <section className="space-y-3 break-words rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 tabIndex={-1} ref={title} className="focus-ring scroll-mt-6 font-semibold">
          {write ? 'Preview ready' : result.more ? `Showing the first ${count} records` : match}
        </h4>
        <Badge tone="success">{write ? 'No changes made' : 'Read successful'}</Badge>
      </div>
      {write ? <>
        <p>{action} <strong>{target.name}</strong> with these values after confirmation.</p>
        <Values values={result.values} />
        {result.filters.length > 0 && <div>
          <h5 className="font-medium">Only where</h5>
          {result.filters.map(f => <p key={f.name + f.op}>{f.name} {comparisons[f.op]} {String(f.value)}</p>)}
        </div>}
        <p className="text-xs text-muted">The gateway checked the request. Database constraints are checked only when the change runs.</p>
      </> : target.action !== 'count' && (
        result.rows.length ? result.rows.map((row, i) => (
          <div key={i} className="text-xs">
            {result.rows.length > 1 && <h5 className="font-medium">Record {i + 1}</h5>}
            <Values values={row} />
          </div>
        )) : <p className="text-xs text-muted">Check the filter values or try a different sample.</p>
      )}
      <details className="border-t border-border pt-3">
        <summary className="focus-ring cursor-pointer text-xs font-medium">Technical details (JSON)</summary>
        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(result, null, 2)}</pre>
      </details>
    </section>
  );
}
