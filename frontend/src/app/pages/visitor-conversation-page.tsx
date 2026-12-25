import {useEffect, useRef} from 'react';
import {useParams, useSearchParams} from 'react-router';
import {conversationFacts} from '@/features/history/conversation-facts';
import {ConversationStatus} from '@/features/history/conversation-status';
import {ConversationSummary} from '@/features/history/conversation-summary';
import {ExchangeDetails} from '@/features/history/exchange-details';
import {useVisitorUpdates, VISITOR_REFRESH_FALLBACK_MS} from '@/features/history/use-visitor-updates';
import {useOrgId} from '@/features/organizations/organization-context';
import {getVisitorConversation} from '@/lib/api';
import {cn} from '@/lib/cn';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {Tile} from '@/ui/tile';
import {BackLink} from '../shell/back-link';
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
  const showOrigin = !!exchanges && !conversationFacts(exchanges).sameOrigin;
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
      <BackLink to={back}>{selectedId ? 'Messages' : 'Conversations'}</BackLink>
      <PageHeader title="Visitor conversation" actions={data ? <ConversationStatus status={data.status} /> : null} />
      {exchanges ? <ConversationSummary exchanges={exchanges} /> : null}
      {conversation.loading ? <Skeleton className="h-40 rounded-xl" role="status" aria-label="Loading transcript" /> : null}
      {conversation.error ? (
        <Alert tone="danger" title="Could not load this conversation"
          action={<Button variant="outline" size="sm" onClick={conversation.reload}>Try again</Button>}>{conversation.error}</Alert>
      ) : null}
      {exchanges ? (
        <Tile>
          <ol role="list" aria-label="Conversation transcript" className="mx-auto w-full max-w-3xl space-y-3">
          {exchanges.map((turn) => {
            const selected = turn.id === selectedId;
            return (
              <li key={turn.id} ref={selected ? target : undefined} aria-current={selected ? 'true' : undefined}
                className={cn('scroll-m-4 space-y-4 rounded-lg p-3', selected && 'bg-primary/5')}>
                <ExchangeDetails exchange={turn} showOrigin={showOrigin} onPromoted={conversation.reload} />
              </li>
            );
          })}
        </ol>
        </Tile>
      ) : null}
    </ScrollPage>
  );
}
