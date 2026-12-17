import {Link} from 'react-router';
import {ChevronRight, ThumbsDown, ThumbsUp} from 'lucide-react';
import {cn} from '@/lib/cn';
import type {Exchange} from '@/lib/api';
import {formatRelative} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {ANSWER_STATUS, CHANNEL_LABEL, FEEDBACK_LABEL} from './exchange-labels';
import {visitorConversationPath} from './visitor-conversation-path';

/** Visitor questions, newest first. Open a row to see the visitor conversation. */
export function ExchangesTable({items, stale}: {items: Exchange[]; stale: boolean}) {
  return (
    <div className={cn('transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
      <Table stack>
        <TableHead>
          <tr>
            <TableHeaderCell className="w-28">Asked</TableHeaderCell>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell className="hidden md:table-cell">Result</TableHeaderCell>
            <TableHeaderCell className="hidden sm:table-cell">Channel</TableHeaderCell>
            <TableHeaderCell className="hidden sm:table-cell">Release</TableHeaderCell>
            <TableHeaderCell className="w-10" aria-label="Conversation" />
          </tr>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id}>
              <TableCell className="whitespace-nowrap tabular-nums text-muted">{formatRelative(item.createdAt)}</TableCell>
              <TableCell className="w-full max-w-0">
                <Link to={visitorConversationPath(item.conversationId, item.id)} title={item.question} className="focus-ring block truncate rounded-sm font-medium hover:underline">
                  {item.question}
                </Link>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap md:table-cell">
                <span className="flex items-center gap-1.5">
                  <Badge tone={ANSWER_STATUS[item.status].tone} dot>{ANSWER_STATUS[item.status].label}</Badge>
                  {item.feedback ? (
                    <span className={item.feedback === 'up' ? 'text-muted' : 'text-danger'} title={FEEDBACK_LABEL[item.feedback]}>
                      {item.feedback === 'up' ? <ThumbsUp className="size-3.5" aria-label={FEEDBACK_LABEL.up} /> : <ThumbsDown className="size-3.5" aria-label={FEEDBACK_LABEL.down} />}
                    </span>
                  ) : null}
                  {item.promotedCaseId ? <Badge tone="outline">Test</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap text-xs text-muted sm:table-cell">{CHANNEL_LABEL[item.channel]}</TableCell>
              <TableCell className="hidden whitespace-nowrap font-mono text-xs text-muted sm:table-cell">r{item.release}</TableCell>
              <TableCell className="text-right">
                <Link to={visitorConversationPath(item.conversationId, item.id)} aria-label={`Open conversation for ${item.question}`}
                  className="focus-ring inline-grid size-8 place-items-center rounded-md text-muted hover:bg-fg/6 hover:text-fg">
                  <ChevronRight className="size-4" aria-hidden />
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
