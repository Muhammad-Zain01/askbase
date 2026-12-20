import {Check, ExternalLink} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';

/** Where someone is in a setup that takes more than one screen. */
export function StepProgress({steps, current}: {steps: readonly string[]; current: number}) {
  return (
    <ol aria-label="Setup steps" ref={(list) => list?.scrollIntoView({block: 'nearest'})} className="flex flex-wrap gap-x-5 gap-y-2">
      {steps.map((label, index) => (
        <li key={label} aria-current={index === current ? 'step' : undefined} className={cn('flex items-center gap-2 text-xs', index === current ? 'font-medium text-primary' : 'text-muted')}>
          <span aria-hidden className={cn('grid size-6 place-items-center rounded-full border text-2xs font-semibold tabular-nums',
            index === current ? 'border-primary bg-primary text-primary-text' : index < current ? 'border-primary/30 bg-primary/8 text-primary' : 'border-border')}>
            {index < current ? <Check className="size-3.5" /> : index + 1}
          </span>
          {label}
        </li>
      ))}
    </ol>
  );
}

/** Numbered instructions, one action each. */
export function Instructions({items}: {items: readonly {title: string; body?: ReactNode}[]}) {
  return (
    <ol className="space-y-4">
      {items.map(({title, body}, index) => (
        <li key={title} className="flex gap-3">
          <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/8 text-2xs font-semibold text-primary tabular-nums">{index + 1}</span>
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <p className="text-sm font-medium">{title}</p>
            {body && <div className="space-y-2 text-xs text-muted">{body}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function OutsideLink({href, children}: {href: string; children: ReactNode}) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-link inline-flex items-center gap-1">
      {children}
      <ExternalLink aria-hidden className="size-3" />
    </a>
  );
}

/** A name exactly as the other product shows it. */
export function Term({children}: {children: ReactNode}) {
  return <strong className="font-medium text-fg">{children}</strong>;
}
