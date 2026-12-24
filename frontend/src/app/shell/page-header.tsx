import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {InfoTip} from '@/ui/info-tip';

/** The title row at the top of a page, with room for actions on the right. Explanations go in `info`, behind an "i". */
export function PageHeader({title, description, info, actions, actionClassName}: {actionClassName?: string; title: string; description?: ReactNode; info?: ReactNode; actions?: ReactNode}) {
  return (
    <div className="flex flex-col gap-3 md:min-h-(--control-h) md:flex-row md:items-end md:justify-between md:gap-6">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <h1 className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
          {info ? <InfoTip label={title} side="bottom">{info}</InfoTip> : null}
        </div>
        {description ? <div className="mt-1 max-w-2xl text-sm text-muted">{description}</div> : null}
      </div>
      {actions ? <div className={cn('flex max-w-full shrink-0 flex-wrap items-center gap-2', actionClassName)}>{actions}</div> : null}
    </div>
  );
}
