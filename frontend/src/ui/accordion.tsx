import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';

/** Rows that open one by one, for text too long to show at once. */
export const Accordion = ({children, ...props}: {children: ReactNode; 'aria-label'?: string}) => <ul className="-mx-2.5 divide-y divide-border" {...props}>{children}</ul>;

/** One row: its title, an optional quiet line under it and a value at the right. `open` starts it open. */
export function AccordionItem({title, detail, aside, open = false, children}: {title: ReactNode; detail?: ReactNode; aside?: ReactNode; open?: boolean; children: ReactNode}) {
  return (
    <li className="py-1">
      <details className="group" open={open}>
        <summary className="focus-ring flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm hover:bg-background [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium wrap-anywhere">{title}</span>
            {detail && <span className="block text-2xs text-muted wrap-anywhere">{detail}</span>}
          </span>
          {aside && <span className="shrink-0 text-xs text-muted tabular-nums">{aside}</span>}
        </summary>
        <div className="px-2.5 pt-1 pb-3">{children}</div>
      </details>
    </li>
  );
}
