import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {Tile} from '@/ui/tile';
import {Tooltip} from '@/ui/tooltip';

/** Put this on the title's link or button and it covers the whole card. */
export const cardAction = 'text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:-outline-offset-4 focus-visible:after:outline-current/60';

/** One number of the period: its name, what it is about, the value and a trend line. `detail` shows on hover and focus. */
export function Stat({label, title = label, icon: Icon, value, unit, detail, note, lead = false, className, children}: {
  label: string;
  /** The label as a link or button, with `cardAction`. */
  title?: ReactNode;
  icon: LucideIcon;
  value: ReactNode;
  unit?: string;
  detail?: string;
  /** A warning or state that must stay visible, in two or three words. */
  note?: {text: string; warning: boolean};
  /** The one coloured card of the row. */
  lead?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const card = (
    // Closing a panel with the mouse returns the focus here, which should not open the detail again.
    <Tile role="group" aria-label={label} onFocus={event => { if (!event.target.matches(':focus-visible')) event.preventDefault(); }}
      className={cn('group/stat relative min-h-41.5 pb-15.5 md:pb-15.5', lead && 'glow-card text-primary-text shadow-lg shadow-primary/20', className)}>
      <div className="flex justify-between gap-1 md:gap-2">
        <div className="min-w-0 pt-1.5">
          <h2 className="text-sm leading-5 font-medium">{title}</h2>
          {note && <p className={cn('text-2xs', note.warning ? 'text-warning' : 'text-muted')}>{note.text}</p>}
        </div>
        <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-full transition-colors md:size-9',
          lead ? 'bg-white/16 group-hover/stat:bg-white/26' : 'bg-primary/8 text-primary group-hover/stat:bg-primary/15')}>
          <Icon className="size-4 md:size-[18px]" />
        </span>
      </div>
      <div className="mt-auto flex flex-wrap items-baseline gap-x-1.5 font-semibold tabular-nums">
        <span className="text-3xl tracking-tight">{value}</span>
        {unit && <span className="text-base font-medium opacity-60">{unit}</span>}
      </div>
      {detail && <p className="sr-only">{detail}</p>}
      <div className={lead ? '' : 'text-primary'}>{children}</div>
    </Tile>
  );
  return detail ? <Tooltip label={detail}>{card}</Tooltip> : card;
}
