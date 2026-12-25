import {useEffect, useRef, type ReactNode} from 'react';
import {cn} from '@/lib/cn';

export interface TabItem<T extends string> {
  value: T;
  label: string;
  /** A count shown after the label. */
  count?: number;
}

const tabId = (id: string, value: string) => `${id}-tab-${value}`;

/** Pills on the grey panel that show one part of a page at a time. Arrow keys move between them. */
export function Tabs<T extends string>({id, value, onValueChange, items, className, 'aria-label': ariaLabel}: {id: string; className?: string; value: T; onValueChange: (value: T) => void; items: TabItem<T>[]; 'aria-label': string}) {
  const index = items.findIndex((item) => item.value === value);
  const list = useRef<HTMLDivElement>(null);
  // On a narrow screen the row scrolls sideways. A link can open a tab at its far end, so bring that one into view.
  useEffect(() => {
    const row = list.current;
    const tab = row?.children[index];
    if (!row || !tab) return;
    // Runs at once, and again when the font loads or the window changes the sizes.
    const sizes = new ResizeObserver(() => {
      const edge = row.getBoundingClientRect();
      const {left, right} = tab.getBoundingClientRect();
      if (left < edge.left) row.scrollLeft -= edge.left - left;
      else if (right > edge.right) row.scrollLeft += right - edge.right;
    });
    sizes.observe(row);
    sizes.observe(tab);
    return () => sizes.disconnect();
  }, [index]);
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={ariaLabel}
      className={cn('flex gap-1 overflow-x-auto [scrollbar-width:none]', className)}
      onKeyDown={(event) => {
        const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!move) return;
        event.preventDefault();
        const next = (index + move + items.length) % items.length;
        onValueChange(items[next]!.value);
        (event.currentTarget.children[next] as HTMLElement | undefined)?.focus();
      }}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            id={tabId(id, item.value)}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onValueChange(item.value)}
            className={cn('flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium outline-none transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary/55', active ? 'bg-surface text-primary' : 'text-muted hover:text-fg')}
          >
            {item.label}
            {item.count !== undefined ? <span className="rounded-full bg-primary/8 px-1.5 text-2xs leading-5 tabular-nums text-muted">{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({id, value, children}: {id: string; value: string; children: ReactNode}) {
  return (
    <div role="tabpanel" aria-labelledby={tabId(id, value)} className="space-y-3.5 md:space-y-5">
      {children}
    </div>
  );
}
