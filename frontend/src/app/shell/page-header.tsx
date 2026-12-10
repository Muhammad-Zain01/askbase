import type {ReactNode} from 'react';
import {InfoTip} from '@/ui/info-tip';

/** The title row at the top of a page, with room for actions on the right. Explanations go in `info`, behind an "i". */
export function PageHeader({title, description, info, actions}: {title: string; description?: ReactNode; info?: ReactNode; actions?: ReactNode}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold leading-tight tracking-[-0.025em] [overflow-wrap:anywhere]">{title}</h1>
          {info ? <InfoTip label={title} side="bottom">{info}</InfoTip> : null}
        </div>
        {description ? <div className="mt-1.5 max-w-2xl text-sm text-muted">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
