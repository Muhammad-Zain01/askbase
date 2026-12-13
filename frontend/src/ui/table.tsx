import type {HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes} from 'react';
import {ArrowDown, ArrowUp, ChevronsUpDown} from 'lucide-react';
import {cn} from '@/lib/cn';

/** Stack the cells of a dense row on narrow screens. Use data-label on values that need a visible heading. */
export const Table = ({className, stack, ...props}: HTMLAttributes<HTMLTableElement> & {stack?: boolean}) => (
  <div className="@container w-full overflow-x-auto rounded-[inherit]">
    <table className={cn('w-full border-collapse text-left text-sm', stack && 'stack-table', className)} {...props} />
  </div>
);
export const TableHead = ({className, ...props}: HTMLAttributes<HTMLTableSectionElement>) => <thead className={cn('bg-surface-alt/65', className)} {...props} />;
export const TableBody = (props: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...props} />;

/** A row. `selected` tints it; `onClick` makes the whole row a hover target. */
export const TableRow = ({className, selected, ...props}: HTMLAttributes<HTMLTableRowElement> & {selected?: boolean}) => (
  <tr data-selected={selected || undefined} className={cn('border-b border-border/80 transition-colors last:border-0 data-[selected]:bg-primary/6', props.onClick && 'cursor-pointer hover:bg-primary/4 focus-within:bg-primary/4', className)} {...props} />
);
export const TableHeaderCell = ({className, ...props}: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('h-11 whitespace-nowrap border-b border-border px-4 text-xs font-medium text-muted first:pl-(--pad) last:pr-(--pad)', className)} {...props} />
);
export const TableCell = ({className, ...props}: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn('h-16 px-4 py-3 first:pl-(--pad) last:pr-(--pad)', className)} {...props} />;

/** A column heading that sorts the table when clicked. */
export function SortableHeader({label, active, direction, onSort, className}: {label: string; active: boolean; direction: 'asc' | 'desc'; onSort: () => void; className?: string}) {
  const Icon = !active ? ChevronsUpDown : direction === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHeaderCell className={className} aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={onSort} className={cn('focus-ring -mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-fg', active && 'text-fg')}>
        {label}
        <Icon className="size-3" aria-hidden />
      </button>
    </TableHeaderCell>
  );
}
