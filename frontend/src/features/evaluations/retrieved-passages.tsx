import {CircleCheck} from 'lucide-react';
import type {Evidence, Execution} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {evidenceRetrieval} from './report';

/** Every passage retrieval returned for a question, not only the ones the answer cited. */
export function RetrievedPassages({execution, evidence}: {execution: Execution; evidence: Evidence[]}) {
  const quotes = evidence.map((e) => e.text.trim()).filter(Boolean);
  const cited = new Set(execution.citations.map((c) => c.id));
  const retrieval = evidenceRetrieval(evidence, execution.retrieved_contexts);

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-medium text-muted">Passages retrieved ({execution.retrieved_contexts.length})</h4>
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
      <ol className="space-y-2">
        {execution.retrieved_contexts.map((passage) => (
          <li key={passage.id} className="rounded-md border border-border p-3">
            <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
              <span className="font-mono font-medium text-primary">[{passage.id}]</span>
              <span>
                {passage.filename}
                {passage.page !== null ? ` · page ${passage.page}` : ''}
              </span>
              <span>· similarity {passage.score.toFixed(3)}</span>
              {cited.has(passage.id) ? <Badge tone="primary">Cited in the answer</Badge> : null}
              {quotes.some((quote) => passage.text.includes(quote)) ? <Badge tone="success">Contains an expected quote</Badge> : null}
            </div>
            <p className="line-clamp-6 whitespace-pre-wrap text-xs leading-relaxed">{passage.text}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
