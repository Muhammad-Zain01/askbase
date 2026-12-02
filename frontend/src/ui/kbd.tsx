import type {HTMLAttributes} from 'react';
import {cn} from '@/lib/cn';

/** A keyboard key hint: <Kbd>⌘K</Kbd>. */
export const Kbd = ({className, ...props}: HTMLAttributes<HTMLElement>) => (
  <kbd className={cn('inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] border border-border bg-surface-alt px-1 font-sans text-2xs font-medium text-muted', className)} {...props} />
);
