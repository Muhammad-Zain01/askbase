import type {Citation} from '@/lib/api';
import {passageLocation} from '@/lib/format';
import {Sheet, SheetContent} from '@/ui/sheet';

/** The full text of one cited passage, with where it came from. */
export function CitationSheet({citation, onClose}: {citation: Citation | null; onClose: () => void}) {
  return (
    <Sheet open={citation !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {citation ? (
        <SheetContent title={citation.source_title || citation.filename} description={`Source ${citation.id}`}>
          {citation.source_url?.match(/^https?:\/\//i) ? (
            <a href={citation.source_url} target="_blank" rel="noreferrer" className="mb-4 block break-all text-sm text-primary underline">{citation.source_url}</a>
          ) : null}
          <dl className="mb-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-md bg-surface-alt px-3 py-2">
              <dt className="text-muted">Location</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{passageLocation(citation)}</dd>
            </div>
            <div className="rounded-md bg-surface-alt px-3 py-2">
              <dt className="text-muted">Similarity</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{citation.score.toFixed(2)}</dd>
            </div>
          </dl>
          <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-muted">Passage text</p>
          <blockquote className="whitespace-pre-wrap break-words rounded-md border-l-2 border-primary bg-surface-alt/50 px-4 py-3 text-sm leading-relaxed">{citation.text}</blockquote>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
