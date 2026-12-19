import {useState} from 'react';
import {ChevronRight, MessagesSquare, ThumbsDown, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import {listVisitorConversations} from '@/lib/api';
import {formatRelative, pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {useIsAdmin, useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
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
    <Card>
      <CardHeader title="Conversations">
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Segmented<Show> size="sm" aria-label="Show" value={show}
            onValueChange={(value) => {setShow(value); setOffset(0);}}
            options={[{value: 'all', label: 'All'}, {value: 'down', label: 'Not helpful'}]} />
          {admin && <Select aria-label="Channel" className="h-8 w-36 text-xs" value={channel ?? ALL_CHANNELS}
            onValueChange={(value) => {setChannel(value === ALL_CHANNELS ? null : value); setOffset(0);}}
            options={[{value: ALL_CHANNELS, label: 'All channels'}, ...(channels.data ?? []).map((item) => ({value: item.id, label: item.name, detail: CHANNEL_LABEL[item.kind]}))]} />}
          {data ? <span className="text-xs tabular-nums text-muted">{pluralize(data.total, 'conversation')}</span> : null}
        </div>
      </CardHeader>
      {sessions.error ? (
        <div className="p-(--pad)">
          <Alert tone="danger" title="Could not load conversations"
            action={<Button variant="outline" size="sm" onClick={sessions.reload}>Try again</Button>}>{sessions.error}</Alert>
        </div>
      ) : null}
      {sessions.loading ? (
        <div role="status" aria-label="Loading conversations" className="space-y-1.5 p-(--pad)">
          {Array.from({length: 4}, (_, index) => <Skeleton key={index} className="h-8" />)}
        </div>
      ) : null}
      {rows.length > 0 ? (
        <Table stack>
          <TableHead>
            <tr>
              <TableHeaderCell className="w-28">Last activity</TableHeaderCell>
              <TableHeaderCell>First question</TableHeaderCell>
              <TableHeaderCell className="hidden sm:table-cell">Channel</TableHeaderCell>
              <TableHeaderCell className="hidden text-right sm:table-cell">Messages</TableHeaderCell>
              <TableHeaderCell>Status</TableHeaderCell>
              <TableHeaderCell className="hidden sm:table-cell">Feedback</TableHeaderCell>
              <TableHeaderCell className="w-10" aria-label="Open conversation" />
            </tr>
          </TableHead>
          <TableBody>
            {rows.map((item) => {
              const path = visitorConversationPath(item.id);
              return (
                <TableRow key={item.id}>
                  <TableCell className="whitespace-nowrap tabular-nums text-muted">{formatRelative(item.lastActivityAt)}</TableCell>
                  <TableCell className="w-full max-w-0">
                    <Link to={path} title={item.title} className="focus-ring block truncate rounded-sm font-medium hover:underline">{item.title}</Link>
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-xs text-muted sm:table-cell">{channelLabel(item)}</TableCell>
                  <TableCell className="hidden text-right tabular-nums sm:table-cell">{item.exchangeCount}</TableCell>
                  <TableCell><ConversationStatus status={item.status} /></TableCell>
                  <TableCell className="hidden whitespace-nowrap text-xs text-muted sm:table-cell">
                    {item.helpfulCount || item.unhelpfulCount ? (
                      <div className="flex items-center gap-3 tabular-nums">
                        {item.helpfulCount ? <span className="inline-flex items-center gap-1" aria-label={`${item.helpfulCount} helpful`}><ThumbsUp className="size-3 text-muted" aria-hidden />{item.helpfulCount}</span> : null}
                        {item.unhelpfulCount ? <span className="inline-flex items-center gap-1" aria-label={`${item.unhelpfulCount} not helpful`}><ThumbsDown className="size-3 text-danger" aria-hidden />{item.unhelpfulCount}</span> : null}
                      </div>
                    ) : '—'}
                  </TableCell>
                  <TableCell className="text-right">
                    <Link to={path} className="focus-ring inline-grid size-8 place-items-center rounded-md text-muted hover:bg-fg/6 hover:text-fg" aria-label={`Open conversation: ${item.title}`}><ChevronRight className="size-4" aria-hidden /></Link>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : data && offset === 0 && data.items.length === 0 ? (
        <EmptyState icon={<MessagesSquare aria-hidden />} title={filtered ? 'No conversations match' : 'No conversations yet'}
          description={filtered ? 'Try another filter.' : 'Conversations appear here after visitors chat with your assistant.'} />
      ) : null}
      {data ? <Pager offset={offset} pageSize={PAGE_SIZE} shown={data.items.length} total={data.total} noun="conversation" busy={sessions.stale} onPage={setOffset} /> : null}
    </Card>
  );
}
