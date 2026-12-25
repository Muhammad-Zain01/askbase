import type {ButtonHTMLAttributes} from 'react';
import {cn} from '@/lib/cn';

/** `onColor` is for a switch on a coloured tile. */
export function Switch({checked, onColor = false, ...props}: ButtonHTMLAttributes<HTMLButtonElement> & {checked: boolean; onColor?: boolean}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={cn('focus-ring group relative flex h-6 w-10 shrink-0 items-center rounded-full bg-fg/20 p-0.5 transition-colors disabled:opacity-55', onColor ? 'aria-checked:bg-white/32' : 'aria-checked:bg-primary')}
      {...props}
    >
      <span className="size-5 rounded-full bg-surface shadow-xs transition-transform group-aria-checked:translate-x-4" />
    </button>
  );
}
