import type {HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes} from 'react';
import {ArrowDown, ArrowUp, ChevronsUpDown} from 'lucide-react';
import {cn} from '@/lib/cn';

/** A dense data table. Put it inside a <Card> (or `TableFrame`) for its border. `stack` stacks the cells of each row
 * on narrow screens; use data-label on values that need a visible heading then. */
export const Table = ({className, stack, ...props}: HTMLAttributes<HTMLTableElement> & {stack?: boolean}) => (
  <div className="@container w-full overflow-x-auto rounded-[inherit]">
    <table className={cn('w-full border-collapse text-left text-sm tabular-nums', stack && 'stack-table', className)} {...props} />
  </div>
);

/** The bordered box around a table that is not inside a card. */
export const TableFrame = ({className, ...props}: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('overflow-hidden rounded-lg border border-border bg-surface shadow-xs', className)} {...props} />
);

export const TableHead = ({className, ...props}: HTMLAttributes<HTMLTableSectionElement>) => <thead className={cn('bg-surface-alt', className)} {...props} />;
export const TableBody = (props: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...props} />;

/** A row. `selected` tints it; `onClick` makes the whole row a hover target. */
export const TableRow = ({className, selected, ...props}: HTMLAttributes<HTMLTableRowElement> & {selected?: boolean}) => (
  <tr data-selected={selected || undefined} className={cn('border-b border-border last:border-0 data-[selected]:bg-primary/5', props.onClick && 'cursor-pointer hover:bg-fg/[0.02] focus-within:bg-fg/[0.02]', className)} {...props} />
);
export const TableHeaderCell = ({className, ...props}: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('h-9 whitespace-nowrap border-b border-border px-3 text-xs font-medium text-muted first:pl-(--pad) last:pr-(--pad)', className)} {...props} />
);
export const TableCell = ({className, ...props}: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn('h-11 px-3 py-2 align-middle first:pl-(--pad) last:pr-(--pad)', className)} {...props} />;

/** A column heading that sorts the table when clicked. */
export function SortableHeader({label, active, direction, onSort, className}: {label: string; active: boolean; direction: 'asc' | 'desc'; onSort: () => void; className?: string}) {
  const Icon = !active ? ChevronsUpDown : direction === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHeaderCell className={className} aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" onClick={onSort} className={cn('focus-ring -mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-fg', active && 'text-primary')}>
        {label}
        <Icon className="size-3.5" aria-hidden />
      </button>
    </TableHeaderCell>
  );
}
