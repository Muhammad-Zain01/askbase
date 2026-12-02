import type {HTMLAttributes, ReactNode} from 'react';
import {cn} from '@/lib/cn';

/** A bordered surface. Group related things; do not nest cards. */
export function Card({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('rounded-lg border border-border bg-surface', className)} {...props} />;
}

/** The top of a card: a title with an optional description on the left, and `actions` on the right. */
export function CardHeader({title, description, actions, className, children}: {title?: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string; children?: ReactNode}) {
  return (
    <div className={cn('flex items-start justify-between gap-3 px-(--pad) pt-[calc(var(--pad)-4px)]', className)}>
      {title !== undefined ? (
        <div className="min-w-0">
          <CardTitle>{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
      ) : null}
      {children}
      {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
    </div>
  );
}

export function CardTitle({className, ...props}: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn('text-sm font-semibold tracking-[-0.005em]', className)} {...props} />;
}

export function CardDescription({className, ...props}: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn('mt-0.5 text-xs text-muted', className)} {...props} />;
}

export function CardContent({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-(--pad)', className)} {...props} />;
}

export function CardFooter({className, ...props}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex items-center gap-2 border-t border-border bg-surface-alt/40 px-(--pad) py-2.5', className)} {...props} />;
}
