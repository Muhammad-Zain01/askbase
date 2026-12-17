import type {ButtonHTMLAttributes, ReactNode} from 'react';
import {LoaderCircle} from 'lucide-react';
import {BrandMark} from '@/app/shell/brand';
import {APP_NAME} from '@/app/app-info';
import {cn} from '@/lib/cn';

/** The shared message language: the operator chat, the visitor chat and the saved transcript all draw messages with these. */

/** What a person asked: right-aligned in a quiet bordered box. */
export function UserMessage({content, label = 'Your question', meta}: {content: string; label?: string; meta?: ReactNode}) {
  return (
    <article aria-label={label} className="animate-rise flex flex-col items-end gap-1">
      {meta}
      <p className="max-w-[80%] whitespace-pre-wrap wrap-anywhere rounded-lg border border-border bg-fg/[0.04] px-3 py-2 text-sm">{content}</p>
    </article>
  );
}

/** The line above an answer: a small brand tile, the assistant's name and quiet metadata. */
export function AssistantHeader({name = APP_NAME, meta}: {name?: string; meta?: ReactNode}) {
  return (
    <div className="mb-1.5 flex min-w-0 items-center gap-2 text-xs">
      <BrandMark size={20} />
      <span className="truncate font-medium">{name}</span>
      {meta ? <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-muted">{meta}</span> : null}
    </div>
  );
}

/** An answer: header, body, and the sources and actions the caller adds. Actions show on hover or focus. */
export function AssistantMessage({label = 'Answer', name, meta, children, actions}: {label?: string; name?: string; meta?: ReactNode; children: ReactNode; actions?: ReactNode}) {
  return (
    <article aria-label={label} className="animate-rise group min-w-0">
      <AssistantHeader name={name} meta={meta} />
      <div className="min-w-0 text-sm">{children}</div>
      {actions ? <div className="mt-1.5 -ml-1.5 flex items-center gap-0.5 transition-opacity pointer-fine:opacity-0 focus-within:opacity-100 group-hover:opacity-100">{actions}</div> : null}
    </article>
  );
}

/** A compact source: number, title and where it is. Spreads button props so it can be a sheet trigger. */
export function SourceChip({number, title, detail, className, ...props}: {number: number; title: string; detail: string} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={cn('focus-ring inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border border-border bg-surface px-2 text-xs transition-colors hover:border-primary/40 hover:bg-primary/5', className)} {...props}>
      <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-sm bg-primary/8 px-1 font-mono text-2xs text-primary">{number}</span>
      <span className="truncate font-medium">{title}</span>
      <span className="min-w-0 max-w-40 shrink truncate text-muted">{detail}</span>
    </button>
  );
}

/** A subtle inline status while an answer is on its way. */
export function PendingStatus({children}: {children: ReactNode}) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted" role="status">
      <LoaderCircle className="size-3 animate-spin" aria-hidden />
      {children}
    </p>
  );
}
