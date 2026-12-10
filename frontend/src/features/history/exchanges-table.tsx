import {ChevronRight, ThumbsDown, ThumbsUp} from 'lucide-react';
import {cn} from '@/lib/cn';
import type {Exchange} from '@/lib/api';
import {formatRelative} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {ANSWER_STATUS, FEEDBACK_LABEL} from './exchange-labels';

/** Visitor questions, newest first. Open a row to see the visitor conversation. */
export function ExchangesTable({items, selectedId, stale, onOpen}: {items: Exchange[]; selectedId: string; stale: boolean; onOpen: (item: Exchange) => void}) {
  return (
    <div className={cn('rounded-lg border border-border bg-surface transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
      <Table>
        <TableHead>
          <tr>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell className="hidden md:table-cell">Result</TableHeaderCell>
            <TableHeaderCell className="hidden sm:table-cell">Release</TableHeaderCell>
            <TableHeaderCell>Asked</TableHeaderCell>
            <TableHeaderCell className="w-8" aria-label="Conversation" />
          </tr>
        </TableHead>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.id} selected={item.id === selectedId} onClick={() => onOpen(item)} className="group">
              <TableCell className="w-full max-w-0 py-2.5">
                <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(item); }} className="focus-ring line-clamp-2 w-full whitespace-normal rounded-sm text-left font-medium">
                  {item.question}
                </button>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted">{item.answer}</p>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap md:table-cell">
                <span className="flex items-center gap-1.5">
                  <Badge tone={ANSWER_STATUS[item.status].tone}>{ANSWER_STATUS[item.status].label}</Badge>
                  {item.feedback ? (
                    <span className={item.feedback === 'up' ? 'text-primary' : 'text-danger'} title={FEEDBACK_LABEL[item.feedback]}>
                      {item.feedback === 'up' ? <ThumbsUp className="size-3.5" aria-label={FEEDBACK_LABEL.up} /> : <ThumbsDown className="size-3.5" aria-label={FEEDBACK_LABEL.down} />}
                    </span>
                  ) : null}
                  {item.promotedCaseId ? <Badge tone="outline">Test</Badge> : null}
                </span>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap text-muted sm:table-cell">Release {item.release}</TableCell>
              <TableCell className="whitespace-nowrap text-muted">{formatRelative(item.createdAt)}</TableCell>
              <TableCell className="w-8 text-muted">
                <button type="button" aria-label={`Open conversation for ${item.question}`}
                  className="focus-ring grid size-8 place-items-center rounded-md hover:bg-surface-alt"
                  onClick={(event) => { event.stopPropagation(); onOpen(item); }}>
                  <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
