import {CircleCheck} from 'lucide-react';
import type {Evidence, Execution} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {evidenceRetrieval} from './report';

const GRADE_LABEL = {1: 'Partially relevant', 2: 'Directly relevant'} as const;

/** Every passage retrieval returned for a question, in rank order, not only the ones the answer cited. */
export function RetrievedPassages({execution, evidence}: {execution: Execution; evidence: Evidence[]}) {
  const quotes = evidence.map((e) => ({text: e.text.trim(), relevance: e.relevance ?? null})).filter((quote) => quote.text);
  const cited = new Set(execution.citations.map((c) => c.id));
  const retrieval = evidenceRetrieval(evidence, execution.retrieved_contexts);

  return (
    <section className="space-y-2 px-(--pad) py-3">
      <h3 className="text-xs font-medium text-muted">Retrieved passages ({execution.retrieved_contexts.length})</h3>
      {retrieval.status === 'found' ? (
        <p className="inline-flex items-center gap-1 text-xs text-success">
          <CircleCheck className="size-3.5" aria-hidden />
          Retrieval found the passage the question was written from.
        </p>
      ) : null}
      {retrieval.status === 'missed' || retrieval.status === 'partial' ? (
        <p className="text-xs text-warning">
          {retrieval.status === 'missed' ? 'None of the expected quotes appear in the retrieved passages.' : 'Some expected quotes do not appear in the retrieved passages.'} That points to a retrieval
          problem rather than a writing problem. (A quote that spans two passages can look missed.)
        </p>
      ) : null}
      {execution.retrieved_contexts.length === 0 ? <p className="text-xs text-muted">Nothing was retrieved for this question.</p> : null}
      <ol className="divide-y divide-border rounded-md border border-border">
        {execution.retrieved_contexts.map((passage, index) => {
          const matched = quotes.filter((quote) => passage.text.includes(quote.text));
          const grade = matched.reduce<1 | 2 | null>((best, quote) => (quote.relevance !== null && (best === null || quote.relevance > best) ? quote.relevance : best), null);
          return (
            <li key={passage.id} className="space-y-1.5 px-3 py-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                <span className="font-mono text-2xs">#{index + 1}</span>
                <span className="font-mono font-medium text-fg">[{passage.id}]</span>
                <span className="min-w-0 truncate">
                  {passage.filename}
                  {passage.page !== null ? ` · page ${passage.page}` : ''}
                </span>
                <span className="font-mono text-2xs tabular-nums">{passage.score.toFixed(3)}</span>
                <span className="ml-auto flex flex-wrap items-center gap-1">
                  {cited.has(passage.id) ? <Badge tone="outline">Cited</Badge> : null}
                  {matched.length ? <Badge tone="success">Expected quote</Badge> : null}
                  {grade !== null ? <Badge tone={grade === 2 ? 'success' : 'warning'}>{GRADE_LABEL[grade]}</Badge> : null}
                </span>
              </div>
              <p className="line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed">{passage.text}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
