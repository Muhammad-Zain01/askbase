import {Search} from 'lucide-react';
import type {Citation, RetrievalTrace} from '@/lib/api';
import {passageLocation, pluralize} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';

export function RetrievalInspector({retrieval, citations}: {retrieval: RetrievalTrace; citations: Citation[]}) {
  const {passages, latency_ms: latency} = retrieval;
  const cited = new Set(citations.map((passage) => passage.id));

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="xs" className="text-muted"><Search aria-hidden /> Inspect retrieval</Button>
      </SheetTrigger>
      <SheetContent title="Retrieval inspector" description="Passages ranked by similarity for this answer." className="w-[min(35rem,calc(100%-1rem))]">
        <dl className="mb-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-md border border-border px-3 py-2">
            <dt className="text-xs text-muted">Retrieval latency</dt>
            <dd className="mt-1 font-medium tabular-nums">{latency.toLocaleString()} ms</dd>
          </div>
          <div className="rounded-md border border-border px-3 py-2">
            <dt className="text-xs text-muted">Retrieved</dt>
            <dd className="mt-1 font-medium">{pluralize(passages.length, 'passage')}</dd>
          </div>
        </dl>
        {passages.length ? (
          <ol className="space-y-3" aria-label="Retrieved passages">
            {passages.map((passage) => (
              <li key={passage.id} className="space-y-2 rounded-md border border-border px-3 py-3">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  <span className="font-mono text-primary">#{passage.rank}</span>
                  <span className="break-words font-medium [overflow-wrap:anywhere]">{passage.source_title || passage.filename}</span>
                  <span className="text-muted">{passageLocation(passage)}</span>
                  <span className="ml-auto tabular-nums text-muted">Score {passage.score.toFixed(3)}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={passage.sent_to_model ? 'primary' : 'neutral'}>{passage.sent_to_model ? 'Sent to model' : 'Omitted from model context'}</Badge>
                  {cited.has(passage.id) ? <Badge tone="success">Cited in answer</Badge> : null}
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{passage.text}</p>
              </li>
            ))}
          </ol>
        ) : <p className="text-sm text-muted">No passages were retrieved for this answer.</p>}
      </SheetContent>
    </Sheet>
  );
}
