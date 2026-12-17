import type {HTMLAttributes} from 'react';
import {cn} from '@/lib/cn';

/** A keyboard key hint: <Kbd>⌘K</Kbd>. */
export const Kbd = ({className, ...props}: HTMLAttributes<HTMLElement>) => (
  <kbd className={cn('bevel-neutral inline-flex h-5 min-w-5 items-center justify-center rounded-sm px-1.5 font-sans text-2xs font-medium text-muted', className)} {...props} />
);
