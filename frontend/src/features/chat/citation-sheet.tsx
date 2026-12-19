import type {Citation} from '@/lib/api';
import {passageLocation} from '@/lib/format';
import {Sheet, SheetContent} from '@/ui/sheet';
import {MonoBadge} from './passage-card';

/** The full text of one cited passage, with where it came from. */
export function CitationSheet({citation, onClose}: {citation: Citation | null; onClose: () => void}) {
  return (
    <Sheet open={citation !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {citation ? (
        <SheetContent title={citation.source_title || citation.filename} description={`Source ${citation.id} · ${citation.kind === 'tool' ? 'Tool result' : citation.kind === 'web' ? 'Web page' : passageLocation(citation)}`}>
          <div className="mb-3 flex items-center gap-1.5 text-xs text-muted">
            {citation.score === null ? <span>Read {citation.fetched_at && new Date(citation.fetched_at).toLocaleString()}{citation.truncated ? ' · Excerpt' : ''}</span>
              : <><span>Similarity</span><MonoBadge className="text-fg">{citation.score.toFixed(2)}</MonoBadge></>}
          </div>
          {citation.kind !== 'tool' && citation.kind !== 'web' && (
            <p className="mb-3 text-xs text-muted">
              Source {citation.id} matches the reference in the reply. Chunk {citation.chunk} is the numbered passage in this document.
              {citation.score !== null && ' Similarity measures how closely this passage matches the search. It cannot tell you whether the answer is correct.'}
            </p>
          )}
          {citation.source_url?.match(/^https?:\/\//i) ? (
            <a href={citation.source_url} target="_blank" rel="noreferrer" className="mb-3 block break-all text-xs text-link">{citation.source_url}</a>
          ) : null}
          <p className="mb-1 text-2xs font-medium text-muted">Passage text</p>
          <blockquote className="whitespace-pre-wrap break-words rounded-md border border-border border-l-2 border-l-fg/40 bg-surface-alt px-3 py-2 text-sm leading-relaxed">{citation.text}</blockquote>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
