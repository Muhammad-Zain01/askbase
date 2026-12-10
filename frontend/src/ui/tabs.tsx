import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';

export interface TabItem<T extends string> {
  value: T;
  label: string;
  /** A count shown after the label. */
  count?: number;
}

const tabId = (id: string, value: string) => `${id}-tab-${value}`;

/** Underlined tabs that show one part of a page at a time. Arrow keys move between them. */
export function Tabs<T extends string>({id, value, onValueChange, items, 'aria-label': ariaLabel}: {id: string; value: T; onValueChange: (value: T) => void; items: TabItem<T>[]; 'aria-label': string}) {
  const index = items.findIndex((item) => item.value === value);
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex gap-6 overflow-x-auto border-b border-border"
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
            className={cn('focus-ring flex shrink-0 items-center gap-2 border-b-2 px-0.5 pb-2.5 pt-1 text-sm font-medium transition-colors', active ? 'border-primary text-fg' : 'border-transparent text-muted hover:text-fg')}
          >
            {item.label}
            {item.count !== undefined ? <span className="rounded-full bg-surface-alt px-1.5 text-2xs tabular-nums text-muted">{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({id, value, children}: {id: string; value: string; children: ReactNode}) {
  return (
    <div role="tabpanel" aria-labelledby={tabId(id, value)} className="space-y-4">
      {children}
    </div>
  );
}
