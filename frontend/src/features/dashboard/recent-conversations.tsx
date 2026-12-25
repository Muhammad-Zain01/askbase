import {MessagesSquare, ThumbsDown, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import {ChannelIcon} from '@/features/channels/channel-icon';
import {ConversationStatus} from '@/features/history/conversation-status';
import {channelLabel} from '@/features/history/exchange-labels';
import {visitorConversationPath} from '@/features/history/visitor-conversation-path';
import {useOrgId} from '@/features/organizations/organization-context';
import {listVisitorConversations} from '@/lib/api';
import {cn} from '@/lib/cn';
import {formatRelative} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {Tile, TileHeader} from '@/ui/tile';
import {tileRow} from './tile-row';

const SHOWN = 5;

/** What visitors asked last, whatever the period. It uses the Conversations list, so the dashboard summary stays free of content. */
export function RecentConversations() {
  const orgId = useOrgId();
  const {data, error, reload} = useResource(`recent-conversations:${orgId}`, (signal) => listVisitorConversations(orgId, SHOWN, 0, {}, signal));
  return (
    <Tile aria-label="Recent conversations" className="@2xl:col-span-full">
      <TileHeader title="Recent conversations"
        actions={data && data.total > 0 && <Link className={cn(buttonVariants({variant: 'outline', size: 'sm'}))} to="/visitors">View all</Link>} />
      {error ? (
        <Alert tone="danger" title="Could not load conversations"
          action={<Button variant="outline" size="sm" onClick={reload}>Reload conversations</Button>}>{error}</Alert>
      ) : !data ? (
        <div role="status" aria-label="Loading conversations" className="space-y-3">
          {Array.from({length: SHOWN}, (_, index) => <Skeleton key={index} className="h-10" />)}
        </div>
      ) : data.items.length === 0 ? (
        <EmptyState icon={<MessagesSquare aria-hidden />} title="No conversations yet"
          description="Conversations appear here after visitors chat with your assistant." />
      ) : (
        <ul aria-label="Recent conversations" className="-mx-2 space-y-1">
          {data.items.map((item) => (
            <li key={item.id}>
              <Link to={visitorConversationPath(item.id)} className={cn(tileRow, 'group focus-ring hover:bg-background')}>
                <ChannelIcon kind={item.channelKind} />
                <span className="min-w-0 flex-1">
                  <span title={item.title} className="block truncate leading-5 font-medium">{item.title}</span>
                  <span className="block truncate text-2xs text-muted tabular-nums">
                    {channelLabel(item)}{item.status !== 'live' && ` · ${formatRelative(item.lastActivityAt)}`}
                  </span>
                </span>
                {item.unhelpfulCount > 0 ? <Vote label="Not helpful" /> : item.helpfulCount > 0 && <Vote label="Helpful" />}
                {item.status === 'live' && <ConversationStatus status="live" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

/** One not helpful vote matters more than any number of helpful ones, so a conversation shows a single mark. */
function Vote({label}: {label: 'Helpful' | 'Not helpful'}) {
  const Icon = label === 'Helpful' ? ThumbsUp : ThumbsDown;
  return <Badge tone={label === 'Helpful' ? 'primary' : 'danger'} role="img" aria-label={label} title={label} className="shrink-0 px-2"><Icon className="size-3.5" aria-hidden /></Badge>;
}
