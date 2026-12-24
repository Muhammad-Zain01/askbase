import {MessagesSquare, ThumbsDown, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import {ConversationStatus} from '@/features/history/conversation-status';
import {channelLabel} from '@/features/history/exchange-labels';
import {visitorConversationPath} from '@/features/history/visitor-conversation-path';
import {useOrgId} from '@/features/organizations/organization-context';
import {listVisitorConversations} from '@/lib/api';
import {formatRelative, pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';

const SHOWN = 5;

/** What visitors asked last, whatever the period. It uses the Conversations list, so the dashboard summary stays free of content. */
export function RecentConversations() {
  const orgId = useOrgId();
  const {data, error, reload} = useResource(`recent-conversations:${orgId}`, (signal) => listVisitorConversations(orgId, SHOWN, 0, {}, signal));
  return (
    <Card role="region" aria-label="Recent conversations" className="min-w-0">
      <CardHeader title="Recent conversations" info="The latest visitor conversations, named after their first question."
        actions={data && data.total > 0 && <Link className="text-link text-xs" to="/visitors">View all</Link>} />
      {error ? (
        <div className="p-(--pad)">
          <Alert tone="danger" title="Could not load conversations"
            action={<Button variant="outline" size="sm" onClick={reload}>Reload conversations</Button>}>{error}</Alert>
        </div>
      ) : !data ? (
        <div role="status" aria-label="Loading conversations" className="space-y-3 p-(--pad)">
          {Array.from({length: SHOWN}, (_, index) => <Skeleton key={index} className="h-10" />)}
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState icon={<MessagesSquare aria-hidden />} title="No conversations yet"
          description="Conversations appear here after visitors chat with your assistant." />
      ) : (
        <ul aria-label="Recent conversations" className="divide-y divide-border">
          {data.items.map((item) => (
            <li key={item.id} className="last:[&>a]:rounded-b-lg">
              <Link to={visitorConversationPath(item.id)} className="focus-ring flex items-center gap-4 px-(--pad) py-3 hover:bg-fg/3">
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span title={item.title} className="block truncate text-sm font-medium">{item.title}</span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums text-muted">
                    <span className="break-words">{channelLabel(item)} · {pluralize(item.exchangeCount, 'message')}</span>
                    {item.helpfulCount > 0 && <span className="inline-flex items-center gap-1"><ThumbsUp className="size-3" aria-hidden />{item.helpfulCount} helpful</span>}
                    {item.unhelpfulCount > 0 && <span className="inline-flex items-center gap-1 text-danger"><ThumbsDown className="size-3" aria-hidden />{item.unhelpfulCount} not helpful</span>}
                  </span>
                </span>
                {item.status === 'live'
                  ? <ConversationStatus status="live" />
                  : <span className="shrink-0 text-xs tabular-nums text-muted">{formatRelative(item.lastActivityAt)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
