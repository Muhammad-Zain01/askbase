import {useId, useState, type PointerEvent} from 'react';
import {cn} from '@/lib/cn';
import {axisStep} from './chart-math';
import {shortAmount} from './usage-days';

export interface ChartDay {
  day: string;
  coverage: 'full' | 'partial' | 'unavailable';
  /** What the day holds, for screen readers. */
  summary: string;
  /** What the card beside the bar says on top of the values. */
  note?: string;
  warning?: string;
  series: {label: string; color: string; value: string | null}[];
}

const format = (options: Intl.DateTimeFormatOptions) => {
  const formatter = new Intl.DateTimeFormat('en', {timeZone: 'UTC', ...options});
  return (day: string) => formatter.format(new Date(day));
};
const longDate = format({dateStyle: 'medium'});
const cardDate = format({weekday: 'short', day: 'numeric', month: 'short'});
const weekday = format({weekday: 'short'});
const dayOfMonth = format({day: 'numeric'});
const labels = {full: 'Full day', partial: 'Partial day', unavailable: 'Unavailable'};

// Only pixel heights use floats. The card and the accessible name keep the exact ledger strings.
const total = (row: ChartDay) => row.series.reduce((sum, part) => sum + Number(part.value ?? 0), 0);
const missing = (row: ChartDay) => row.series.every(part => part.value === null);

function dayLabel(row: ChartDay) {
  const values = row.series.filter(s => s.value !== null).map(s => s.label + ' ' + s.value);
  return [longDate(row.day) + ' UTC', labels[row.coverage], row.summary, ...values, row.warning].filter(Boolean).join(', ');
}

/**
 * One soft bar per day, with today strong. Pointing at, tapping or focusing a day moves the highlight there and opens a
 * card with its values. `money` writes the label over the bar as an amount. One tab stop per timeline: the arrow keys, Home and End move between days.
 */
export function DailyChart({label, rows, axis = false, money = false, className}: {label: string; rows: ChartDay[]; axis?: boolean; money?: boolean; className?: string}) {
  const [active, setActive] = useState<number | null>(null);
  const hint = useId();
  const last = rows.length - 1;
  const shown = active ?? last;
  const month = rows.length > 7;
  const peak = Math.max(...rows.map(total));
  const step = axisStep(peak);
  const top = axis ? step * 3 : peak;

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setActive(Math.min(last, Math.max(0, Math.floor((event.clientX - box.left) / box.width * rows.length))));
  };

  return (
    <div role="group" aria-label={label} className={cn('relative flex min-h-59 flex-1 text-2xs tabular-nums', axis && 'pl-8', className)}>
      <p className="sr-only" id={hint}>Days are in UTC. Use left and right arrows, Home or End to inspect days.</p>
      <div className="relative flex min-w-0 flex-1 touch-pan-y" onPointerDown={follow} onPointerMove={follow}
        onPointerLeave={event => { if (event.pointerType === 'mouse') setActive(null); }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setActive(null); }}>
        {axis && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-7.5 bottom-6.5 text-muted">
            {[0, 1, 2, 3].map(line => (
              <span key={line} className="absolute inset-x-0 border-t border-border" style={{bottom: line / 3 * 100 + '%'}}>
                <span className="absolute -top-2 right-full pr-2">{(step * line).toLocaleString('en-US', {notation: 'compact'})}</span>
              </span>
            ))}
          </div>
        )}
        {rows.map((row, index) => {
          const value = total(row);
          const on = index === shown;
          return (
            <button key={row.day} type="button" aria-label={dayLabel(row)} aria-describedby={hint} aria-pressed={on} tabIndex={on ? 0 : -1}
              className={cn('group relative flex min-w-0 flex-1 flex-col items-center justify-end pt-7.5 pb-6.5 outline-none', on && 'z-10')}
              onClick={() => setActive(index)} onFocus={() => setActive(index)}
              onKeyDown={event => {
                if (event.key === 'Escape') setActive(null);
                const next = event.key === 'Home' ? 0 : event.key === 'End' ? last :
                  event.key === 'ArrowLeft' ? index - 1 : event.key === 'ArrowRight' ? index + 1 : null;
                if (next === null) return;
                event.preventDefault();
                event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
              }}>
              {missing(row) ? <span aria-hidden className="pb-1 text-muted">–</span> : (
                <span aria-hidden style={{height: peak > 0 ? value / top * 100 + '%' : 0}}
                  className={cn('relative min-h-1 transition-colors group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-primary/55',
                    month ? 'w-[min(1.125rem,78%)] rounded-sm' : 'w-[min(2.875rem,74%)] rounded-md',
                    value === 0 ? 'bg-border' : row.coverage === 'partial' ? on ? 'hatch-strong' : 'hatch' : on ? 'bg-primary' : 'bar-soft')}>
                  {on && <span className="absolute bottom-full left-1/2 mb-1.5 -translate-x-1/2 rounded-sm bg-primary px-2 leading-5 font-semibold whitespace-nowrap text-primary-text">{money ? shortAmount(String(value)) : value.toLocaleString('en-US')}</span>}
                </span>
              )}
              <span aria-hidden className={cn('absolute bottom-0 whitespace-nowrap', on ? 'font-semibold text-fg' : 'text-muted')}>
                {!month ? weekday(row.day) : (last - index) % 5 === 0 && dayOfMonth(row.day)}
              </span>
            </button>
          );
        })}
        {active !== null && <DayCard row={rows[active]!} center={(active + 0.5) / rows.length} today={active === last} />}
      </div>
    </div>
  );
}

/** Beside the bar, on the side with more room, and never outside the chart. The bar's accessible name says the same. */
function DayCard({row, center, today}: {row: ChartDay; center: number; today: boolean}) {
  const offset = (share: number) => `min(${share * 100}% + 2rem, 100% - 11.5rem)`;
  const value = total(row);
  return (
    <div aria-hidden className="pointer-events-none absolute top-5 z-20 w-46 rounded-lg bg-surface px-3.5 py-3 text-xs shadow-pop"
      style={center < 0.5 ? {left: offset(center)} : {right: offset(1 - center)}}>
      <p className="flex items-baseline justify-between gap-2 font-semibold">
        {cardDate(row.day)}
        {row.coverage === 'partial' && <span className="text-2xs font-normal text-muted">{today ? 'So far' : labels.partial}</span>}
      </p>
      {row.series.length > 1 && value > 0 && (
        <div className="mt-2 mb-2.5 flex h-2.5 gap-0.5">
          {row.series.map(part => Number(part.value) > 0 && <span key={part.label} className={cn('min-w-1 rounded-xs', part.color)} style={{flex: Number(part.value) / value}} />)}
        </div>
      )}
      {!missing(row) && (
        <ul className="mt-1 space-y-0.5 text-muted">
          {row.series.map(part => part.value !== null && (
            <li key={part.label} className="flex items-center gap-2">
              <span className={cn('size-2 shrink-0 rounded-xs', part.color)} />{part.label}
              <span className="ml-auto min-w-0 break-all font-medium text-fg">{part.value}</span>
            </li>
          ))}
        </ul>
      )}
      {row.note && <p className="mt-1 text-2xs text-muted">{row.note}</p>}
      {row.warning && <p className="mt-1 text-2xs text-warning">{row.warning}</p>}
    </div>
  );
}
