import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  /** A brand's mark before the label. It stands on its own small circle, so it stays readable when picked. */
  mark?: ReactNode;
  /** How many things the choice holds, shown after the label. */
  count?: number;
  /** Needed when `label` is only an icon. */
  'aria-label'?: string;
}

/** A small set of choices side by side in a grey pill, the picked one filled (a date range, a view). Arrow keys move
 * between them. Directly on a grey panel, make the pill white with `bg-surface`. */
export function Segmented<T extends string>({value, onValueChange, options, size = 'md', className, 'aria-label': ariaLabel}: {/** Null until something is picked. */ value: T | null; onValueChange: (value: T) => void; options: SegmentedOption<T>[]; size?: 'sm' | 'md'; className?: string; 'aria-label'?: string}) {
  const index = options.findIndex((o) => o.value === value);
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('inline-flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] rounded-full bg-background p-1', size === 'sm' ? 'h-9' : 'h-10.5', className)}
      onKeyDown={(event) => {
        const move = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (!move) return;
        event.preventDefault();
        const next = options[(index + move + options.length) % options.length]!;
        onValueChange(next.value);
        (event.currentTarget.children[(index + move + options.length) % options.length] as HTMLElement | undefined)?.focus();
      }}
    >
      {options.map((option, position) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={option['aria-label']}
            tabIndex={position === Math.max(index, 0) ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'focus-ring inline-flex h-full shrink-0 items-center justify-center whitespace-nowrap gap-1.5 rounded-full text-xs font-medium transition-colors [&_svg]:size-4',
              option.mark ? 'gap-1 pr-2 pl-1.5 sm:gap-1.5 sm:pr-3.5 sm:pl-2' : size === 'sm' ? 'px-3.5' : 'px-4.5', active ? 'glow-key text-primary-text' : 'text-muted hover:text-fg',
            )}
          >
            {option.mark && <span className="grid size-5 shrink-0 place-items-center rounded-full bg-surface text-fg [&_svg]:size-3.5" aria-hidden>{option.mark}</span>}
            {option.label}{option.count !== undefined && <>{' '}<span className="tabular-nums opacity-65">{option.count}</span></>}
          </button>
        );
      })}
    </div>
  );
}
