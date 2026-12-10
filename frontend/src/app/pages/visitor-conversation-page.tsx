import {useEffect, useRef} from 'react';
import {ArrowLeft} from 'lucide-react';
import {Link, useParams, useSearchParams} from 'react-router';
import {ConversationStatus} from '@/features/history/conversation-status';
import {ExchangeDetails} from '@/features/history/exchange-details';
import {useVisitorUpdates, VISITOR_REFRESH_FALLBACK_MS} from '@/features/history/use-visitor-updates';
import {PromoteForm} from '@/features/history/promote-form';
import {useOrgId} from '@/features/organizations/organization-context';
import {getVisitorConversation} from '@/lib/api';
import {cn} from '@/lib/cn';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function VisitorConversationPage() {
  const orgId = useOrgId();
  const {conversationId = ''} = useParams();
  const [params] = useSearchParams();
  const selectedId = params.get('exchange');
  const target = useRef<HTMLLIElement>(null);
  const scrolledTo = useRef<string | null>(null);
  const conversation = useResource(`visitor-conversation:${orgId}:${conversationId}`,
    (signal) => getVisitorConversation(orgId, conversationId, signal), () => VISITOR_REFRESH_FALLBACK_MS);
  useVisitorUpdates(conversation.reload);
  const data = conversation.data;
  const exchanges = data?.exchanges;
  const selectedExists = exchanges?.some((turn) => turn.id === selectedId);

  useEffect(() => {
    if (selectedId && target.current && scrolledTo.current !== selectedId) {
      target.current.scrollIntoView({block: 'nearest'});
      scrolledTo.current = selectedId;
    }
  }, [selectedId, selectedExists]);

  const back = selectedId ? '/visitors?view=messages' : '/visitors';
  return (
    <ScrollPage>
      <div className="mx-auto max-w-3xl space-y-5">
        <Link to={back} className="focus-ring inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-muted hover:text-fg">
          <ArrowLeft className="size-4" aria-hidden /> {selectedId ? 'Messages' : 'Conversations'}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <PageHeader title="Visitor conversation"
            description={exchanges ? pluralize(exchanges.length, 'saved exchange') : undefined} />
          {data ? <ConversationStatus status={data.status} /> : null}
        </div>
        {conversation.loading ? <Skeleton className="h-40" role="status" aria-label="Loading transcript" /> : null}
        {conversation.error ? (
          <Alert tone="danger" title="Could not load this conversation"
            action={<Button variant="outline" size="sm" onClick={conversation.reload}>Try again</Button>}>{conversation.error}</Alert>
        ) : null}
        {exchanges ? (
          <ol aria-label="Conversation transcript" className="space-y-4">
            {exchanges.map((turn) => {
              const selected = turn.id === selectedId;
              return (
                <li key={turn.id} ref={selected ? target : undefined} aria-current={selected ? 'true' : undefined}
                  className={cn('scroll-m-4 space-y-4 rounded-lg border border-border bg-surface p-5',
                    selected && 'border-primary/45 bg-primary/[0.04]')}>
                  <ExchangeDetails exchange={turn} />
                  {turn.status !== 'pending' ? <details className="border-t border-border pt-3">
                    <summary className="cursor-pointer text-sm font-medium text-primary">Use as a test</summary>
                    <div className="mt-3"><PromoteForm exchange={turn} onDone={conversation.reload} /></div>
                  </details> : null}
                </li>
              );
            })}
          </ol>
        ) : null}
      </div>
    </ScrollPage>
  );
}
