import {SourceChip} from '@/features/chat/message-parts';
import {sourceDetail} from '@/features/chat/source-detail';
import {useOrgId} from '@/features/organizations/organization-context';
import {getExchangePassage, type Exchange} from '@/lib/api';
import {passageLocation} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';

function SourcePassage({exchangeId, sourceIndex}: {exchangeId: string; sourceIndex: number}) {
  const orgId = useOrgId();
  const passage = useResource(`visitor-source:${orgId}:${exchangeId}:${sourceIndex}`,
    (signal) => getExchangePassage(orgId, exchangeId, sourceIndex, signal));

  if (passage.loading) return <p role="status" className="text-sm text-muted">Loading passage…</p>;
  if (passage.error) return <Alert tone="info" title="Passage unavailable">{passage.error}</Alert>;
  return (
    <blockquote className="whitespace-pre-wrap rounded-md border border-border border-l-2 border-l-fg/40 bg-surface-alt px-3 py-2 text-sm leading-relaxed wrap-anywhere">
      {passage.data?.text}
    </blockquote>
  );
}

export function ExchangeSources({exchange}: {exchange: Exchange}) {
  return (
    <ul aria-label="Sources" className="mt-2.5 flex flex-wrap gap-1.5">
      {exchange.sources.map((source, index) => {
        const title = source.source_title || source.filename;
        const external = source.kind === 'tool' || source.kind === 'web';
        const location = external ? sourceDetail(source) : source.page === null ? passageLocation(source) : `${passageLocation(source)} · Chunk ${source.chunk}`;
        return (
          <li key={index} className="max-w-full">
            <Sheet>
              <SheetTrigger asChild>
                <SourceChip number={index + 1} title={title} detail={sourceDetail(source)} />
              </SheetTrigger>
              <SheetContent title={title} description={`${location} · Version ${exchange.version}`}>
                {source.source_url?.match(/^https?:\/\//i) ? (
                  <a href={source.source_url} target="_blank" rel="noreferrer" className="mb-3 block text-xs wrap-anywhere text-link">{source.source_url}</a>
                ) : null}
                {!external && (
                  <p className="mb-3 text-xs text-muted">Source {index + 1} is a reference from this reply. Chunk {source.chunk} is the numbered passage in the saved document.</p>
                )}
                {external
                  ? <p className="text-sm text-muted">The original result is not stored in conversation history.</p>
                  : <SourcePassage exchangeId={exchange.id} sourceIndex={index} />}
              </SheetContent>
            </Sheet>
          </li>
        );
      })}
    </ul>
  );
}
