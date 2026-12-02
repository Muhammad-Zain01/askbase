import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';

/** Names and values in two columns: the details of a customer, a licence, an order. */
export function DescriptionList({items, className}: {items: {label: string; value: ReactNode}[]; className?: string}) {
  return (
    <dl className={cn('grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-6 text-sm', className)}>
      {items.map((item) => (
        <div key={item.label} className="col-span-2 grid grid-cols-subgrid border-b border-border py-2.5 last:border-0">
          <dt className="text-muted">{item.label}</dt>
          <dd className="min-w-0 truncate">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
