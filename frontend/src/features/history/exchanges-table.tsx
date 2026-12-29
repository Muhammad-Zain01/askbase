import {Link} from 'react-router';
import {ThumbsDown, ThumbsUp} from 'lucide-react';
import {cn} from '@/lib/cn';
import type {Exchange} from '@/lib/api';
import {formatRelative} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {ChannelIcon} from '@/features/channels/channel-icon';
import {ANSWER_STATUS, channelLabel, FEEDBACK_LABEL} from './exchange-labels';
import {visitorConversationPath} from './visitor-conversation-path';

/** Visitor questions, newest first. A row opens the visitor conversation. */
export function ExchangesTable({items, stale}: {items: Exchange[]; stale: boolean}) {
  return (
    <div className={cn('transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
      <Table stack aria-label="Messages">
        <TableHead>
          <tr>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell>Result</TableHeaderCell>
            <TableHeaderCell className="hidden text-right sm:table-cell">Version</TableHeaderCell>
            <TableHeaderCell className="text-right">Asked</TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id} opens className="relative">
              <TableCell className="w-full max-w-0">
                <div className="flex min-w-0 items-center gap-3">
                  <ChannelIcon kind={item.channelKind} />
                  <div className="min-w-0">
                    <Link to={visitorConversationPath(item.conversationId, item.id)} title={item.question}
                      className={cn(coversRow, 'block truncate font-medium')}>
                      {item.question}
                    </Link>
                    <p className="truncate text-2xs text-muted">{channelLabel(item)}</p>
                  </div>
                </div>
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <span className="flex items-center gap-1.5">
                  <Badge tone={ANSWER_STATUS[item.status].tone} dot>{ANSWER_STATUS[item.status].label}</Badge>
                  {item.feedback ? (
                    <span className={item.feedback === 'up' ? 'text-muted' : 'text-danger'} title={FEEDBACK_LABEL[item.feedback]}>
                      {item.feedback === 'up' ? <ThumbsUp className="size-3.5" aria-label={FEEDBACK_LABEL.up} /> : <ThumbsDown className="size-3.5" aria-label={FEEDBACK_LABEL.down} />}
                    </span>
                  ) : null}
                  {item.evaluationQuestionId ? <Badge tone="outline">Test</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="hidden text-right text-xs text-muted sm:table-cell">#{item.version}</TableCell>
              <TableCell className="text-right text-xs whitespace-nowrap text-muted">{formatRelative(item.createdAt)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
