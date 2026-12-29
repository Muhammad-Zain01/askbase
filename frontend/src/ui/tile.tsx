import type {ComponentProps, ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {InfoTip} from './info-tip';
import {RoundIcon} from './round-icon';

/** A borderless white card on a grey panel. Group related things; never put one in another. */
export function Tile({className, ...props}: ComponentProps<'section'>) {
  return <section {...props} className={cn('flex min-w-0 flex-col rounded-xl bg-surface p-(--pad) [--pad:14px] md:[--pad:18px]', className)} />;
}

/** The title of a tile, with an optional count and "i" beside it and actions at the right. `description` is one short line
 * that must stay visible; background information goes in `info`. */
export function TileHeader({title, count, info, description, actions}: {title: string; count?: number; info?: ReactNode; description?: ReactNode; actions?: ReactNode}) {
  return (
    <div className="mb-3 flex min-h-8 items-center last:mb-0 justify-between gap-x-3 gap-y-2 max-sm:flex-wrap">
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1">
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          {count !== undefined && <span className="min-w-5 rounded-full bg-primary/8 px-1.5 text-center text-2xs leading-5 text-primary tabular-nums">{count}</span>}
          {info && <InfoTip label={title}>{info}</InfoTip>}
        </div>
        {description && <div className="text-xs text-muted">{description}</div>}
      </div>
      {actions && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}

/** Search and filters above a table, on one line that wraps on a phone. */
export const TileToolbar = ({children}: {children: ReactNode}) => <div className="flex flex-wrap items-center gap-2.5 pb-3">{children}</div>;

/** A table at the bottom of a tile. It reaches the edges of the tile, so its text lines up with the title. */
export const TileTable = ({children}: {children: ReactNode}) => <div className="-mx-(--pad) -mb-(--pad)">{children}</div>;

/** Rows with a hairline between them, for things that are not a table. */
export const TileList = ({className, ...props}: ComponentProps<'ul'>) => <ul className={cn('-mx-2.5 -mb-2 divide-y divide-border', className)} {...props} />;

/** One row of a `TileList`. `opens` highlights it as one block when a link inside covers it. */
export const TileRow = ({opens = false, className, children}: {opens?: boolean; className?: string; children: ReactNode}) => (
  <li className="py-1"><div className={cn('relative flex items-center gap-3 rounded-lg px-2.5 py-2.5', opens && 'transition-colors focus-within:bg-background hover:bg-background', className)}>{children}</div></li>
);

/** The last line of a tile: a quiet note at the left, buttons at the right. */
export const TileFooter = ({className, ...props}: ComponentProps<'div'>) => <div className={cn('mt-4 flex flex-wrap items-center justify-end gap-2', className)} {...props} />;

/** One fact about the thing a page shows: its name, an icon and the value, with an optional quiet `note` below it and an
 * `action` that changes it. Put a few in one `FactGrid`. `lead` is the one coloured tile of the page. */
export function FactTile({icon, label, lead = false, note, action, children}: {icon: ReactNode; label: string; lead?: boolean; note?: ReactNode; action?: ReactNode; children: ReactNode}) {
  return (
    <div className={cn('flex min-h-29 min-w-0 flex-col justify-between gap-3 rounded-xl p-(--pad) [--pad:14px] md:[--pad:18px]',
      lead ? 'glow-card text-primary-text shadow-lg shadow-primary/20' : 'bg-surface')}>
      <dt className="flex items-start justify-between gap-2 text-sm font-medium">
        <span className="pt-1.5">{label}</span>
        <RoundIcon className={cn('max-md:size-8', lead && 'bg-white/16 text-primary-text')}>{icon}</RoundIcon>
      </dt>
      <dd className="flex min-w-0 flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="text-lg font-semibold tracking-tight tabular-nums">{children}</div>
          {note && <div className={cn('text-xs', lead ? 'text-primary-text/75' : 'text-muted')}>{note}</div>}
        </div>
        {action}
      </dd>
    </div>
  );
}

/** A row of four `FactTile`, two by two when there is less room. */
export const FactGrid = ({className, ...props}: ComponentProps<'dl'>) => (
  <div className="@container"><dl className={cn('grid grid-cols-2 gap-2.5 md:gap-3.5 @4xl:grid-cols-4', className)} {...props} /></div>
);
