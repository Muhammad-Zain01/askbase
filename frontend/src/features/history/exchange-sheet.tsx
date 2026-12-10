import {useEffect, useRef} from 'react';
import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {getVisitorConversation, type Exchange} from '@/lib/api';
import {formatDateTime, passageLocation, pluralize} from '@/lib/format';
import {cn} from '@/lib/cn';
import {useResource} from '@/lib/use-resource';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Sheet, SheetContent} from '@/ui/sheet';
import {ANSWER_STATUS, FEEDBACK_LABEL} from './exchange-labels';
import {PromoteForm} from './promote-form';

function ExchangeDetails({exchange}: {exchange: Exchange}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto text-xs text-muted">{formatDateTime(exchange.createdAt)} · Release {exchange.release}</span>
        <Badge tone={ANSWER_STATUS[exchange.status].tone}>{ANSWER_STATUS[exchange.status].label}</Badge>
        {exchange.feedback ? (
          <Badge tone={exchange.feedback === 'up' ? 'primary' : 'danger'}>
            {exchange.feedback === 'up' ? <ThumbsUp className="size-3" aria-hidden /> : <ThumbsDown className="size-3" aria-hidden />}
            {FEEDBACK_LABEL[exchange.feedback]}
          </Badge>
        ) : null}
      </div>
      <div>
        <p className="text-2xs font-medium text-muted">Visitor</p>
        <p className="whitespace-pre-wrap break-words text-sm font-medium">{exchange.question}</p>
      </div>
      <div>
        <p className="text-2xs font-medium text-muted">Assistant</p>
        <p className="whitespace-pre-wrap break-words text-sm">{exchange.answer}</p>
        {exchange.sources.length ? (
          <ul aria-label="Sources" className="mt-2 space-y-0.5 break-words text-xs text-muted">
            {exchange.sources.map((source, index) => (
              <li key={index}>{source.source_title || source.filename} · {passageLocation(source)}</li>
            ))}
          </ul>
        ) : null}
      </div>
    </>
  );
}

export function ExchangeSheet({exchange, onClose, onPromoted}: {exchange: Exchange | null; onClose: () => void; onPromoted: () => void}) {
  const orgId = useOrgId();
  const focus = useRef<HTMLLIElement>(null);
  const id = exchange?.id;
  const session = useResource(id ? `${orgId}:${id}` : null, (signal) => getVisitorConversation(orgId, id!, signal));

  useEffect(() => {
    if (session.data && session.data.length > 1) focus.current?.scrollIntoView({block: 'nearest'});
  }, [session.data]);

  return (
    <Sheet open={exchange !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {exchange ? (
        <SheetContent title="Visitor conversation" description={session.data ? pluralize(session.data.length, 'saved exchange') : undefined}
          className="w-[min(42rem,100%)]">
          {session.loading ? <p role="status" className="text-sm text-muted">Loading conversation…</p> : null}
          {session.error ? (
            <Alert tone="danger" title="Could not load this conversation"
              action={<Button variant="outline" size="sm" onClick={session.reload}>Try again</Button>}>{session.error}</Alert>
          ) : null}
          {session.data ? (
            <ol aria-label="Conversation transcript" className="space-y-3">
              {session.data.map((turn) => {
                const selected = turn.id === exchange.id;
                return (
                  <li key={turn.id} ref={selected ? focus : undefined} aria-current={selected ? 'true' : undefined}
                    className={cn('space-y-3 rounded-lg border border-border p-4', selected && 'border-primary/30 bg-primary/[0.04]')}>
                    <ExchangeDetails exchange={selected ? exchange : turn} />
                    {selected ? (
                      <details className="border-t border-border pt-3">
                        <summary className="cursor-pointer text-sm font-medium text-primary">Use as a test</summary>
                        <div className="mt-3"><PromoteForm key={exchange.id} exchange={exchange} onDone={onPromoted} /></div>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          ) : null}
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
