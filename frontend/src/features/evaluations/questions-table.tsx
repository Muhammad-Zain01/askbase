import {ChevronRight} from 'lucide-react';
import {cn} from '@/lib/cn';
import {formatRelative} from '@/lib/format';
import type {EvalQuestion} from '@/lib/api/evaluations';
import {Badge} from '@/ui/badge';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {CASE_KIND_LABEL} from './case-review';
import {REVIEW_STATUS} from './status';

/** Every question with the document it belongs to. Click a row (or press Enter on its question) to open it. */
export function QuestionsTable({items, selectedId, stale, onOpen}: {items: EvalQuestion[]; selectedId: string; stale: boolean; onOpen: (item: EvalQuestion) => void}) {
  return (
    <div className={cn('transition-opacity', stale && 'opacity-60')} aria-busy={stale}>
      <Table stack>
        <TableHead>
          <tr>
            <TableHeaderCell>Question</TableHeaderCell>
            <TableHeaderCell className="hidden lg:table-cell">Document</TableHeaderCell>
            <TableHeaderCell className="hidden md:table-cell">Type</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell className="hidden text-right md:table-cell">Quotes</TableHeaderCell>
            <TableHeaderCell className="hidden text-right lg:table-cell">Added</TableHeaderCell>
            <TableHeaderCell className="w-8" aria-label="Open" />
          </tr>
        </TableHead>
        <TableBody>
          {items.map((item) => {
            const {label, tone} = REVIEW_STATUS[item.review_status];
            const documentName = item.document_name ?? 'Deleted document';
            return (
              <TableRow key={item.id} selected={item.id === selectedId} onClick={() => onOpen(item)} className="group">
                <TableCell className="w-full max-w-0">
                  <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(item); }} className="focus-ring line-clamp-2 w-full whitespace-normal rounded-sm text-left font-medium">
                    {item.question}
                  </button>
                  <span className="mt-0.5 block truncate text-xs text-muted lg:hidden">{documentName}</span>
                </TableCell>
                <TableCell className="hidden lg:table-cell">
                  <span className="block max-w-56 truncate text-muted" title={item.document_name ?? undefined}>
                    {documentName}
                  </span>
                </TableCell>
                <TableCell className="hidden whitespace-nowrap md:table-cell">
                  <Badge tone="outline">{CASE_KIND_LABEL[item.kind]}</Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  <Badge tone={tone} dot>
                    {label}
                  </Badge>
                </TableCell>
                <TableCell className="hidden text-right tabular-nums text-muted md:table-cell">{item.kind === 'answer' ? item.evidence.length : '–'}</TableCell>
                <TableCell className="hidden whitespace-nowrap text-right text-xs text-muted lg:table-cell">{formatRelative(item.dataset_created_at)}</TableCell>
                <TableCell>
                  <ChevronRight className="size-3.5 text-muted/60 transition-colors group-hover:text-fg" aria-hidden />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
