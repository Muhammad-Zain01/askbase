import type {Dashboard} from '@/lib/api/dashboard';
import {Tile, TileHeader} from '@/ui/tile';
import {activityDay, series} from './activity-days';
import {shares} from './chart-math';
import {DailyChart} from './daily-chart';

/** A slice of the half ring, from and to as shares of it. The round corners are drawn by a thick outline. */
function slice(from: number, to: number) {
  const round = 5;
  const outer = 112 - round;
  const inner = 76 + round;
  const at = (radius: number, share: number, pad: number) => {
    const angle = share * Math.PI + pad * (round + 1) / radius;
    return `${120 - radius * Math.cos(angle)} ${120 - radius * Math.sin(angle)}`;
  };
  return `M${at(outer, from, 1)}A${outer} ${outer} 0 0 1 ${at(outer, to, -1)}L${at(inner, to, -1)}A${inner} ${inner} 0 0 0 ${at(inner, from, 1)}Z`;
}

export function ReplySummary({data}: {data: Dashboard}) {
  const totals = series.map(item => ({
    ...item, count: data.daily.reduce((n, day) => day.coverage === 'unavailable' ? n : n + day[item.key], 0),
  }));
  const slices = shares(totals.map(item => item.count));
  return (
    <Tile role="group" aria-label="Reply status">
      <TileHeader title="Reply status"
        info="Counts completed exchanges in the available history. Answered means a reply was given, regardless of accuracy. Conversational includes greetings." />
      <div className="grid min-h-37.5 flex-1 place-items-center">
        <div className="relative w-full max-w-70">
          <svg aria-hidden viewBox="0 0 240 128" className="block w-full fill-current stroke-current" strokeWidth="10" strokeLinejoin="round">
            {data.completed === 0 ? <path className="text-border" d={slice(0, 1)} />
              : totals.map(({key, count, text}, index) => count > 0 && <path key={key} className={text} d={slice(slices[index]!.from, slices[index]!.to)} />)}
          </svg>
          <div className="absolute inset-x-0 bottom-0 text-center">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">{data.completed.toLocaleString('en-US')}</div>
            <div className="text-xs text-muted">{data.completed === 1 ? 'Exchange' : 'Exchanges'}</div>
          </div>
        </div>
      </div>
      <dl className="mt-3.5 space-y-2 text-sm leading-5">
        {totals.map(item => (
          <div key={item.key} className="flex items-center justify-between">
            <dt className="flex items-center gap-2 text-muted"><span className={`size-2 rounded-xs ${item.color}`} />{item.label}</dt>
            <dd className="font-medium tabular-nums">{item.count.toLocaleString('en-US')}</dd>
          </div>
        ))}
      </dl>
    </Tile>
  );
}

export function ActivityChart({data}: {data: Dashboard}) {
  return (
    <Tile className="@2xl:col-span-2">
      <TileHeader title="Daily exchanges"
        info="Each bar counts completed exchanges. Point at, tap or focus a day for the breakdown. Days are in UTC. A striped bar is a partial day and a dash is a day outside the available history." />
      <DailyChart key={data.days} axis label="Exchanges by day" rows={data.daily.map(activityDay)} />
    </Tile>
  );
}
