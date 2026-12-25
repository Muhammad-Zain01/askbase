import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {InfoTip} from '@/ui/info-tip';

/** The title row at the top of a page, with room for actions on the right. Explanations go in `info`, behind an "i". */
export function PageHeader({icon, title, description, info, actions, actionClassName}: {actionClassName?: string; /** The mark of the thing the page shows. */ icon?: ReactNode; title: string; description?: ReactNode; info?: ReactNode; actions?: ReactNode}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 md:min-h-(--control-h)">
      <div className={cn('min-w-0 grow', icon ? 'flex basis-56 items-center gap-3' : 'basis-72')}>
        {icon}
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
            {info ? <InfoTip label={title} side="bottom">{info}</InfoTip> : null}
          </div>
          {description ? <div className={cn('max-w-2xl text-sm text-muted', !icon && 'mt-1')}>{description}</div> : null}
        </div>
      </div>
      {actions ? <div className={cn('flex max-w-full shrink-0 flex-wrap items-center gap-2', actionClassName)}>{actions}</div> : null}
    </div>
  );
}
