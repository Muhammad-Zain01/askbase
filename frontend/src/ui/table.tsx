import type {HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes} from 'react';
import {ArrowDown, ArrowUp, ChevronsUpDown} from 'lucide-react';
import {cn} from '@/lib/cn';

/** A data table. Put it in a `TileTable`: it brings its own gap to the edges, and its text lines
 * up with the title. `stack` stacks the cells of each row on narrow screens; use data-label on values that need a
 * visible heading then. */
export const Table = ({className, stack, ...props}: HTMLAttributes<HTMLTableElement> & {stack?: boolean}) => (
  <div className="@container w-full overflow-x-auto p-2">
    <table className={cn('data-table w-full text-left text-sm tabular-nums', stack && 'stack-table', className)} {...props} />
  </div>
);

/** Put on the link or button that names a row to make it cover the row. The row needs `opens` and `relative`, and any other
 * control in it `relative` too. */
export const coversRow = 'outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-primary/55';

export const TableHead = (props: HTMLAttributes<HTMLTableSectionElement>) => <thead {...props} />;
export const TableBody = (props: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...props} />;

/** A row. `selected` tints it. With `onClick`, or `opens` when a control inside covers it, the whole row is a target. */
export const TableRow = ({className, selected, opens = false, ...props}: HTMLAttributes<HTMLTableRowElement> & {selected?: boolean; opens?: boolean}) => (
  <tr data-selected={selected || undefined} data-opens={opens || props.onClick ? true : undefined} className={cn(props.onClick && 'cursor-pointer', className)} {...props} />
);
const edges = 'first:pl-[calc(var(--pad)-8px)] last:pr-[calc(var(--pad)-8px)]';
export const TableHeaderCell = ({className, ...props}: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('h-9 whitespace-nowrap px-3 text-xs font-medium text-muted', edges, className)} {...props} />
);
export const TableCell = ({className, ...props}: TdHTMLAttributes<HTMLTableCellElement>) => <td className={cn('h-14 px-3 py-2 align-middle', edges, className)} {...props} />;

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
