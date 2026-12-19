import {CircleDashed, Clock3} from 'lucide-react';
import {useId, useLayoutEffect, useRef, useState} from 'react';
import {cn} from '@/lib/cn';

export interface ChartDay {
  day: string;
  coverage: 'full' | 'partial' | 'unavailable';
  summary: string;
  warning?: string;
  series: {label: string; color: string; value: string | null}[];
}

const shortDate = new Intl.DateTimeFormat('en', {timeZone: 'UTC', day: 'numeric', month: 'short'});
const longDate = new Intl.DateTimeFormat('en', {timeZone: 'UTC', dateStyle: 'medium'});
const labels = {full: 'Full day', partial: 'Partial day', unavailable: 'Unavailable'};

// Only pixel heights use floats. Keep exact ledger strings in every visible and accessible value.
function height(row: ChartDay, grouped: boolean) {
  if (grouped) return Math.max(...row.series.map(part => part.value === null ? 0 : Number(part.value)));
  return row.series.reduce((sum, part) => part.value === null ? sum : sum + Number(part.value), 0);
}

function dayLabel(row: ChartDay) {
  const values = row.series.filter(s => s.value !== null).map(s => s.label + ' ' + s.value);
  return [longDate.format(new Date(row.day)) + ' UTC', labels[row.coverage], row.summary, ...values, row.warning].filter(Boolean).join(', ');
}

/** One tab stop per timeline. Preview on hover, select on tap or with the arrow keys. */
export function DailyChart({label, rows, grouped = false}: {label: string; rows: ChartDay[]; grouped?: boolean}) {
  const [selected, setSelected] = useState(rows.length - 1);
  const [hover, setHover] = useState<number>();
  const active = hover ?? selected;
  const current = rows[active]!;
  const scroll = useRef<HTMLDivElement>(null);
  const hint = useId();
  const peak = Math.max(...rows.map(row => height(row, grouped)));
  const month = rows.length > 7;

  useLayoutEffect(() => {
    const el = scroll.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [rows.length]);

  return (
    <div role="group" aria-label={label} className="@container space-y-3 text-xs tabular-nums">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted" id={hint}>
        <span className="inline-flex items-center gap-1"><Clock3 aria-hidden className="size-3.5" />Partial day</span>
        {rows.some(r => r.coverage === 'unavailable') && <span className="inline-flex items-center gap-1">
          <span aria-hidden>—</span>Unavailable
        </span>}
        {rows.some(r => r.warning) && <span className="inline-flex items-center gap-1">
          <CircleDashed className="size-3.5 text-warning" aria-hidden />Incomplete costs
        </span>}
        <span className="ml-auto">{month && <span className="hidden @max-[47rem]:inline">Scroll for more days · </span>}Select a day · UTC</span>
        <span className="sr-only">Use left and right arrows, Home or End to inspect days.</span>
      </div>
      <div className="flex gap-1">
        {peak > 0 && (
          <div aria-hidden className="flex max-w-16 shrink-0 flex-col justify-between pt-5 pb-6 text-right text-2xs text-muted">
            <span>{peak.toString().length > 7 ? '≈' + peak.toExponential(1) : peak}</span>
            <span>0</span>
          </div>
        )}
        <div ref={scroll} className="min-w-0 flex-1 overflow-x-auto p-1" onScroll={() => setHover(undefined)} onPointerLeave={() => setHover(undefined)}>
          <div className="relative flex" style={{minWidth: rows.length * 24}}>
            <div aria-hidden className="pointer-events-none absolute inset-x-0 top-6 bottom-7 flex flex-col justify-between">
              {[0, 1, 2, 3, 4].map(i => <span key={i} className="border-b border-border" />)}
            </div>
            {rows.map((row, index) => {
              const value = height(row, grouped);
              const missing = row.series.every(s => s.value === null);
              const date = new Date(row.day);
              return (
                <button key={row.day} type="button" aria-label={dayLabel(row)} aria-describedby={hint}
                  aria-pressed={index === selected} tabIndex={index === selected ? 0 : -1}
                  className={cn('focus-ring relative min-w-0 flex-1 rounded-sm text-muted', index === active && 'bg-primary/8 text-primary')}
                  onPointerMove={e => { if (e.pointerType === 'mouse') setHover(index); }}
                  onClick={() => setSelected(index)}
                  onFocus={() => { setHover(undefined); setSelected(index); }}
                  onKeyDown={e => {
                    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 :
                      e.key === 'ArrowLeft' ? index - 1 : e.key === 'ArrowRight' ? index + 1 : null;
                    if (next === null) return;
                    e.preventDefault();
                    setHover(undefined);
                    e.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
                  }}>
                  <span aria-hidden className="flex h-6 items-center justify-center gap-0.5 text-2xs font-medium">
                    {!grouped && !month && value > 0 && value < 1000 && <span>{value}</span>}
                    {row.coverage === 'partial' && <Clock3 className="size-3.5" />}
                    {row.warning && <CircleDashed className="size-3.5 text-warning" />}
                  </span>
                  <span aria-hidden className={cn('relative mx-auto flex w-3/4 max-w-10 flex-col-reverse items-center', grouped ? 'h-20' : 'h-32')}>
                    {missing ? <span className="mb-1 text-muted">—</span> : value === 0 ? '0' : (
                      <span className={cn('flex w-full overflow-hidden', grouped ? 'items-end justify-center gap-px' : 'flex-col-reverse rounded-t-sm')} style={{height: value / peak * 100 + '%'}}>
                        {row.series.map(part => part.value !== null && (
                          <span key={part.label} className={cn(part.color, grouped && 'w-1/2 rounded-t-sm')} style={{height: Number(part.value) / value * 100 + '%'}} />
                        ))}
                      </span>
                    )}
                  </span>
                  <span aria-hidden className="flex h-7 items-center justify-center text-2xs leading-none font-medium">
                    {!month && <span className="hidden @md:inline">{shortDate.format(date)}</span>}
                    <span className={month ? '' : '@md:hidden'}>
                      {month && (index === 0 || date.getUTCDate() === 1) && (
                        <span className="block">{shortDate.format(date).split(' ')[0]}</span>
                      )}
                      {date.getUTCDate()}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-surface-alt px-3 py-2.5">
        <div className="min-w-0">
          <div className="font-medium">{shortDate.format(new Date(current.day))} · {labels[current.coverage]}</div>
          <div className="text-muted">{current.summary}</div>
          {current.warning && <div className="text-warning">{current.warning}</div>}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {current.series.map(({label, color, value}) => (
            <div key={label} className="flex min-w-0 items-center gap-1.5">
              <span className={cn('size-2 shrink-0 rounded-sm', color)} />
              <span className="text-muted">{label}</span>
              <span className="break-all font-medium">{value ?? '—'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
