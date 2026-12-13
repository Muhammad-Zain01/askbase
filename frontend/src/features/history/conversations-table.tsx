import {useState} from 'react';
import {ChevronRight, MessagesSquare, ThumbsDown, ThumbsUp} from 'lucide-react';
import {Link} from 'react-router';
import {listVisitorConversations} from '@/lib/api';
import {formatRelative, pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {EmptyState} from '@/ui/empty-state';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {ConversationStatus} from './conversation-status';
import {useVisitorUpdates, VISITOR_REFRESH_FALLBACK_MS} from './use-visitor-updates';
import {visitorConversationPath} from './visitor-conversation-path';

const PAGE_SIZE = 50;

export function ConversationsTable() {
  const orgId = useOrgId();
  const [offset, setOffset] = useState(0);
  const sessions = useResource(`visitor-conversations:${orgId}:${offset}`,
    (signal) => listVisitorConversations(orgId, PAGE_SIZE, offset, signal),
    () => VISITOR_REFRESH_FALLBACK_MS);
  useVisitorUpdates(sessions.reload);
  const data = sessions.data;

  return (
    <>
      <p className="text-sm text-muted">Live shows open visitor chats and questions the assistant is still answering.</p>
      {sessions.error ? (
        <Alert tone="danger" title="Could not load conversations"
          action={<Button variant="outline" size="sm" onClick={sessions.reload}>Try again</Button>}>{sessions.error}</Alert>
      ) : null}
      {sessions.loading ? <Skeleton className="h-32" role="status" aria-label="Loading conversations" /> : null}
      {data?.items.length ? (
        <div className="rounded-lg border border-border bg-surface">
          <Table stack>
            <TableHead>
              <tr>
                <TableHeaderCell>Conversation</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell className="hidden sm:table-cell">Feedback</TableHeaderCell>
                <TableHeaderCell className="hidden md:table-cell">Last activity</TableHeaderCell>
                <TableHeaderCell className="w-10" aria-label="Open conversation" />
              </tr>
            </TableHead>
            <TableBody>
              {data.items.map((item) => {
                const path = visitorConversationPath(item.id);
                return (
                  <TableRow key={item.id}>
                    <TableCell className="w-full max-w-0 py-2.5">
                      <Link to={path} className="focus-ring block truncate rounded-sm font-medium hover:underline">{item.title}</Link>
                      <p className="text-xs text-muted">{pluralize(item.exchangeCount, 'exchange')}</p>
                    </TableCell>
                    <TableCell><ConversationStatus status={item.status} /></TableCell>
                    <TableCell className="hidden whitespace-nowrap text-xs text-muted sm:table-cell">
                      {item.helpfulCount || item.unhelpfulCount ? (
                        <div className="flex items-center gap-3">
                          {item.helpfulCount ? <span className="inline-flex items-center gap-1" aria-label={`${item.helpfulCount} helpful`}><ThumbsUp className="size-3 text-primary" aria-hidden />{item.helpfulCount}</span> : null}
                          {item.unhelpfulCount ? <span className="inline-flex items-center gap-1" aria-label={`${item.unhelpfulCount} not helpful`}><ThumbsDown className="size-3 text-danger" aria-hidden />{item.unhelpfulCount}</span> : null}
                        </div>
                      ) : '—'}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted md:table-cell">{formatRelative(item.lastActivityAt)}</TableCell>
                    <TableCell><Link to={path} className="focus-ring grid size-8 place-items-center rounded-md text-muted hover:bg-surface-alt" aria-label={`Open conversation: ${item.title}`}><ChevronRight className="size-4" aria-hidden /></Link></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : data && offset === 0 ? (
        <EmptyState icon={<MessagesSquare aria-hidden />} title="No visitor conversations yet"
          description="Conversations appear here after visitors chat with your assistant." />
      ) : null}
      {data && (offset > 0 || data.total > PAGE_SIZE) ? (
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={!offset} onClick={() => setOffset(offset - PAGE_SIZE)}>Previous</Button>
          <Button variant="outline" size="sm" disabled={offset + PAGE_SIZE >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</Button>
        </div>
      ) : null}
    </>
  );
}
