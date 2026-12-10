import type {HTMLAttributes} from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '@/lib/cn';

const badgeVariants = cva('inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-2xs font-medium', {
  variants: {
    tone: {
      neutral: 'bg-surface-alt text-muted',
      primary: 'bg-primary/10 text-primary',
      success: 'bg-success/12 text-success',
      warning: 'bg-warning/12 text-warning',
      danger: 'bg-danger/10 text-danger',
      outline: 'border border-border text-muted',
    },
  },
  defaultVariants: {tone: 'neutral'},
});

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;

const DOT: Record<BadgeTone, string> = {neutral: 'bg-muted', primary: 'bg-primary', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger', outline: 'bg-muted'};

/** A short status label. `dot` adds a small coloured dot in front, for states (Active, Past due). */
export function Badge({className, tone, dot, children, ...props}: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants> & {dot?: boolean}) {
  return (
    <span className={cn(badgeVariants({tone}), className)} {...props}>
      {dot ? <span className={cn('size-1.5 rounded-full', DOT[tone ?? 'neutral'])} aria-hidden /> : null}
      {children}
    </span>
  );
}
