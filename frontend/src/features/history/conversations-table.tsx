import {useState} from 'react';
import {MessagesSquare, ThumbsDown, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import {listVisitorConversations} from '@/lib/api';
import {cn} from '@/lib/cn';
import {formatRelative, pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Tile, TileTable, TileToolbar} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {ChannelIcon} from '@/features/channels/channel-icon';
import {ConversationStatus} from './conversation-status';
import {useChannels} from '@/features/channels/use-channels';
import {CHANNEL_LABEL, channelLabel} from './exchange-labels';
import {Pager} from './pager';
import {useVisitorUpdates, VISITOR_REFRESH_FALLBACK_MS} from './use-visitor-updates';
import {visitorConversationPath} from './visitor-conversation-path';

const PAGE_SIZE = 50;
const ALL_CHANNELS = 'all';
type Show = 'all' | 'down';

/** Visitor conversations, newest activity first. */
export function ConversationsTable() {
  const orgId = useOrgId();
  const [offset, setOffset] = useState(0);
  const admin = useIsAdmin();
  const channels = useChannels(admin);
  const [channel, setChannel] = useState<string | null>(null);
  const [show, setShow] = useState<Show>('all');
  const filtered = channel !== null || show !== 'all';
  const sessions = useResource(`visitor-conversations:${orgId}:${channel ?? ALL_CHANNELS}:${show}:${offset}`,
    (signal) => listVisitorConversations(orgId, PAGE_SIZE, offset, {channelId: channel ?? undefined, unhelpful: show === 'down'}, signal),
    () => VISITOR_REFRESH_FALLBACK_MS, {keepPrevious: true});
  useVisitorUpdates(sessions.reload);
  const data = sessions.data;
  const rows = data?.items ?? [];

  return (
    <Tile>
      <TileToolbar>
        <Segmented<Show> size="sm" aria-label="Show" value={show}
          onValueChange={(value) => {setShow(value); setOffset(0);}}
          options={[{value: 'all', label: 'All'}, {value: 'down', label: 'Not helpful'}]} />
        {admin && <Select pill aria-label="Channel" className="ml-auto" value={channel ?? ALL_CHANNELS}
          onValueChange={(value) => {setChannel(value === ALL_CHANNELS ? null : value); setOffset(0);}}
          options={[{value: ALL_CHANNELS, label: 'All channels'}, ...(channels.data ?? []).map((item) => ({value: item.id, label: item.name, detail: CHANNEL_LABEL[item.kind]}))]} />}
        {data ? <span role="status" className="sr-only">{pluralize(data.total, 'conversation')}</span> : null}
      </TileToolbar>
      {sessions.error ? (
        <Alert tone="danger" className="mt-3" title="Could not load conversations"
          action={<Button variant="outline" size="sm" onClick={sessions.reload}>Try again</Button>}>{sessions.error}</Alert>
      ) : null}
      {sessions.loading ? (
        <div role="status" aria-label="Loading conversations" className="space-y-2.5 pt-3">
          {Array.from({length: 4}, (_, index) => <Skeleton key={index} className="h-12 rounded-lg" />)}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <TileTable><Table stack aria-label="Conversations">
          <TableHead>
            <tr>
              <TableHeaderCell>First question</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell className="hidden sm:table-cell">Feedback</TableHeaderCell>
              <TableHeaderCell className="hidden text-right sm:table-cell">Messages</TableHeaderCell>
              <TableHeaderCell className="text-right">Last activity</TableHeaderCell>
            </tr>
          </TableHead>
          <TableBody>
            {rows.map((item) => (
              <TableRow key={item.id} opens className="relative">
                <TableCell className="w-full max-w-0">
                  <div className="flex min-w-0 items-center gap-3">
                    <ChannelIcon kind={item.channelKind} />
                    <div className="min-w-0">
                      <Link to={visitorConversationPath(item.id)} title={item.title} className={cn(coversRow, 'block truncate font-medium')}>{item.title}</Link>
                      <p className="truncate text-2xs text-muted">{channelLabel(item)}</p>
                    </div>
                  </div>
                </TableCell>
                <TableCell><ConversationStatus status={item.status} /></TableCell>
                <TableCell className="hidden whitespace-nowrap text-xs text-muted sm:table-cell">
                  {item.helpfulCount || item.unhelpfulCount ? (
                    <div className="flex items-center gap-3 tabular-nums">
                      {item.helpfulCount ? <span className="inline-flex items-center gap-1" aria-label={`${item.helpfulCount} helpful`}><ThumbsUp className="size-3.5" aria-hidden />{item.helpfulCount}</span> : null}
                      {item.unhelpfulCount ? <span className="inline-flex items-center gap-1" aria-label={`${item.unhelpfulCount} not helpful`}><ThumbsDown className="size-3.5 text-danger" aria-hidden />{item.unhelpfulCount}</span> : null}
                    </div>
                  ) : null}
                </TableCell>
                <TableCell className="hidden text-right sm:table-cell">{item.exchangeCount}</TableCell>
                <TableCell className="text-right text-xs whitespace-nowrap text-muted">{formatRelative(item.lastActivityAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table></TileTable>
      ) : data && offset === 0 && data.items.length === 0 ? (
        <EmptyState icon={<MessagesSquare aria-hidden />} title={filtered ? 'No conversations match' : 'No conversations yet'}
          description={filtered ? 'Try another filter.' : 'Conversations appear here after visitors chat with your assistant.'} />
      ) : null}
      {data ? <Pager offset={offset} pageSize={PAGE_SIZE} shown={data.items.length} total={data.total} noun="conversation" busy={sessions.stale} onPage={setOffset} /> : null}
    </Tile>
  );
}
