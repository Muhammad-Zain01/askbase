import {X} from 'lucide-react';
import type {Citation, RetrievalTrace} from '@/lib/api';
import {passageLocation, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {MonoBadge, PassageCard} from './passage-card';

/** The ranked passages behind one answer, with how long retrieval took. */
export function RetrievalPassages({retrieval, citations}: {retrieval: RetrievalTrace; citations: Citation[]}) {
  const {passages, latency_ms: latency} = retrieval;
  const cited = new Set(citations.map((passage) => passage.id));
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Retrieval finds passages related to the question. Higher similarity means a closer search match. Check the text to verify the reply.</p>
      <dl className="grid grid-cols-2 gap-2 text-xs *:rounded-lg *:bg-background *:px-3 *:py-2">
        <div>
          <dt className="text-muted">Search time</dt>
          <dd className="font-medium tabular-nums">{latency.toLocaleString()} ms</dd>
        </div>
        <div>
          <dt className="text-muted">Retrieved</dt>
          <dd className="font-medium">{pluralize(passages.length, 'passage')}</dd>
        </div>
      </dl>
      {passages.length ? (
        <ol className="divide-y divide-border" aria-label="Retrieved passages">
          {passages.map((passage) => (
            <PassageCard
              key={`${passage.search}-${passage.id}`}
              header={
                <>
                  <MonoBadge>{passage.search ? `Search ${passage.search} · ` : null}#{passage.rank}</MonoBadge>
                  <span className="min-w-0 flex-1 truncate font-medium" title={passage.source_title || passage.filename}>{passage.source_title || passage.filename}</span>
                  <span className="shrink-0 text-muted">{passage.kind === 'tool' ? 'Tool result' : passageLocation(passage)}</span>
                  <MonoBadge className="text-fg">{passage.score?.toFixed(3) ?? (passage.kind === 'tool' ? 'Tool' : 'Web')}</MonoBadge>
                </>
              }
              badges={
                <>
                  <Badge tone={passage.sent_to_model ? 'outline' : 'neutral'}>{passage.sent_to_model ? 'Sent to model' : 'Omitted from model context'}</Badge>
                  {cited.has(passage.id) ? <Badge tone="success">Cited in answer</Badge> : null}
                </>
              }
              text={passage.text}
            />
          ))}
        </ol>
      ) : <p className="text-xs text-muted">No passages were retrieved for this answer.</p>}
    </div>
  );
}

/** The docked inspector column: shows the retrieval of the chosen answer. */
export function RetrievalInspector({retrieval, citations, onClose}: {retrieval: RetrievalTrace | null; citations: Citation[]; onClose: () => void}) {
  return (
    <aside aria-label="Retrieval inspector" className="flex min-h-0 w-80 shrink-0 flex-col rounded-xl bg-surface">
      <div className="flex h-14 shrink-0 items-center gap-2 px-4">
        <h2 className="flex-1 text-base font-semibold tracking-tight">Retrieval inspector</h2>
        <Button variant="ghost" size="icon-sm" aria-label="Close inspector" onClick={onClose}><X aria-hidden /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {retrieval ? <RetrievalPassages retrieval={retrieval} citations={citations} /> : <p className="text-xs text-muted">Ask a question, or choose Inspect retrieval on an answer, to see the passages it was built from.</p>}
      </div>
    </aside>
  );
}
