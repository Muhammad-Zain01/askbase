import type {HTMLAttributes, ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {InfoTip} from './info-tip';

/** A bordered surface. Group related things; do not nest cards. */
export function Card({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg border border-border bg-surface shadow-xs', className)} {...props} />;
}

/** The top bar of a card: a title (and optional description) on the left, `actions` on the right, a rule below.
 * Background information goes in `info`, behind an "i" button. */
export function CardHeader({title, description, info, actions, className, children}: {title?: ReactNode; description?: ReactNode; info?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode}) {
  return (
    <div className={cn('flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-(--pad) py-3', className)}>
      {title !== undefined ? (
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <CardTitle>{title}</CardTitle>
            {info ? <InfoTip label={typeof title === 'string' ? title : 'this section'}>{info}</InfoTip> : null}
          </div>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
      ) : null}
      {children}
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

export function CardTitle({className, ...props}: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-base font-semibold tracking-tight', className)} {...props} />;
}

export function CardDescription({className, ...props}: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('mt-0.5 text-xs text-muted', className)} {...props} />;
}

export function CardContent({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-(--pad)', className)} {...props} />;
}

export function CardFooter({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center gap-2 rounded-b-[inherit] border-t border-border bg-surface-alt px-(--pad) py-3', className)} {...props} />;
}
