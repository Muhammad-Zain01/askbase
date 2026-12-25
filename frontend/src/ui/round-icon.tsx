import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';

/** The tinted round tile around the icon of a row or a tile. */
export const RoundIcon = ({className, children}: {className?: string; children: ReactNode}) => (
  <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-full bg-primary/8 text-primary [&_svg]:size-[18px]', className)}>{children}</span>
);
