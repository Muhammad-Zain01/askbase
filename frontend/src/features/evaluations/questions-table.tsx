import type {Question} from '@/lib/api/evaluations';
import {cn} from '@/lib/cn';
import {Badge} from '@/ui/badge';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {ORIGIN, questionState} from './labels';

/** Every question. Its text opens the drawer and covers the row. */
export function QuestionsTable({items, selectedId, stale, onOpen}: {items: Question[]; selectedId: string; stale: boolean; onOpen: (item: Question) => void}) {
  return (
    <div className={cn('transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
      <Table stack>
        <TableHead>
          <tr>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell>Origin</TableHeaderCell>
            <TableHeaderCell>State</TableHeaderCell>
          </tr>
        </TableHead>
        <TableBody>
          {items.map((item) => {
            const {label, tone} = questionState(item);
            return (
              <TableRow key={item.id} selected={item.id === selectedId} opens className="relative">
                <TableCell className="w-full max-w-0">
                  <button type="button" onClick={() => onOpen(item)} className={cn(coversRow, 'line-clamp-2 w-full text-left font-medium whitespace-normal')}>
                    {item.question}
                  </button>
                </TableCell>
                <TableCell data-label="Origin" className="whitespace-nowrap text-muted">{ORIGIN[item.origin]}</TableCell>
                <TableCell data-label="State" className="whitespace-nowrap"><Badge tone={tone} dot>{label}</Badge></TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
