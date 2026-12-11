import {FileText} from 'lucide-react';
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
    <blockquote className="whitespace-pre-wrap rounded-md border-l-2 border-primary bg-surface-alt/50 px-4 py-3 text-sm leading-relaxed wrap-anywhere">
      {passage.data?.text}
    </blockquote>
  );
}

export function ExchangeSources({exchange}: {exchange: Exchange}) {
  return (
    <ul aria-label="Sources" className="mt-2.5 flex flex-wrap gap-1.5 border-t border-border pt-2.5">
      {exchange.sources.map((source, index) => {
        const title = source.source_title || source.filename;
        const location = source.page === null ? passageLocation(source) : `${passageLocation(source)} · Chunk ${source.chunk}`;
        return (
          <li key={index} className="max-w-full">
            <Sheet>
              <SheetTrigger className="focus-ring inline-flex max-w-full items-start gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-left text-xs transition-colors hover:border-primary/40 hover:bg-primary/5">
                <FileText className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0 wrap-anywhere"><span className="font-medium">{title}</span> <span className="text-muted">· {location}</span></span>
              </SheetTrigger>
              <SheetContent title={title} description={`${location} · Release ${exchange.release}`}>
                {source.source_url?.match(/^https?:\/\//i) ? (
                  <a href={source.source_url} target="_blank" rel="noreferrer" className="mb-4 block text-sm wrap-anywhere text-primary underline">{source.source_url}</a>
                ) : null}
                <SourcePassage exchangeId={exchange.id} sourceIndex={index} />
              </SheetContent>
            </Sheet>
          </li>
        );
      })}
    </ul>
  );
}
