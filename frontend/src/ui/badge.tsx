import type {HTMLAttributes} from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '@/lib/cn';

const badgeVariants = cva('inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-sm px-1.5 text-2xs font-medium ring-1 ring-inset', {
  variants: {
    tone: {
      neutral: 'bg-fg/[0.04] text-muted ring-fg/10',
      primary: 'bg-accent/7 text-accent ring-accent/20',
      success: 'bg-success/7 text-success ring-success/20',
      warning: 'bg-warning/8 text-warning ring-warning/22',
      danger: 'bg-danger/6 text-danger ring-danger/20',
      outline: 'bg-surface text-muted ring-fg/14',
    },
  },
  defaultVariants: {tone: 'neutral'},
});

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;

const DOT: Record<BadgeTone, string> = {neutral: 'bg-muted', primary: 'bg-accent', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger', outline: 'bg-muted'};

/** A short status label. `dot` adds a small square in front, for states (Active, Failed). */
export function Badge({className, tone, dot, children, ...props}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & {dot?: boolean}) {
  return (
    <span className={cn(badgeVariants({tone}), className)} {...props}>
      {dot ? <span className={cn('size-1.5 rounded-[1px]', DOT[tone ?? 'neutral'])} aria-hidden /> : null}
      {children}
    </span>
  );
}
