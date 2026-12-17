import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  /** Needed when `label` is only an icon. */
  'aria-label'?: string;
}

/** A small set of choices side by side, one picked (a date range, a view). Arrow keys move between them. */
export function Segmented<T extends string>({value, onValueChange, options, size = 'md', className, 'aria-label': ariaLabel}: {value: T; onValueChange: (value: T) => void; options: SegmentedOption<T>[]; size?: 'sm' | 'md'; className?: string; 'aria-label'?: string}) {
  const index = options.findIndex((o) => o.value === value);
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg bg-fg/[0.05] p-0.5', size === 'sm' ? 'h-8' : 'h-(--control-h)', className)}
      onKeyDown={(event) => {
        const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!move) return;
        event.preventDefault();
        const next = options[(index + move + options.length) % options.length]!;
        onValueChange(next.value);
        (event.currentTarget.children[(index + move + options.length) % options.length] as HTMLElement | undefined)?.focus();
      }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option['aria-label']}
            tabIndex={active ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'focus-ring inline-flex h-full shrink-0 items-center justify-center whitespace-nowrap gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors [&_svg]:size-4',
              active ? 'bevel-neutral text-primary' : 'border-transparent text-muted hover:text-fg',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
