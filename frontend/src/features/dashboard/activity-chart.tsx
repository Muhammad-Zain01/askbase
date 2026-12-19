import type {Dashboard} from '@/lib/api/dashboard';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {activityDay, series} from './activity-days';
import {DailyChart} from './daily-chart';

const timestamp = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC'});

export function ReplySummary({data}: {data: Dashboard}) {
  const totals = series.map(item => ({
    ...item, count: data.daily.reduce((n, day) => day.coverage === 'unavailable' ? n : n + day[item.key], 0),
  }));
  return (
    <Card role="group" aria-label="Reply status" className="@container flex min-w-0 flex-col">
      <CardHeader title="Reply status"
        info="Counts completed exchanges in the available history. Answered means a reply was given, regardless of accuracy. Conversational includes greetings." />
      <CardContent className="flex flex-1 flex-col items-center justify-evenly gap-5 @md:flex-row">
        <div className="relative grid size-36 shrink-0 place-items-center">
          <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-0 size-full -rotate-90 fill-none" strokeWidth="10">
            <circle cx="50" cy="50" r="44" className="stroke-border" />
            {data.completed > 0 && totals.map(({key, count, stroke}, index) => {
              const start = totals.slice(0, index).reduce((sum, item) => sum + item.count, 0);
              return count > 0 && (
                <circle key={key} cx="50" cy="50" r="44" pathLength={data.completed} className={stroke}
                  strokeDasharray={`${count} ${data.completed - count}`} strokeDashoffset={-start} />
              );
            })}
          </svg>
          <div className="text-center">
            <div className="text-xl font-semibold tabular-nums">{data.completed}</div>
            <div className="text-xs text-muted">{data.completed === 1 ? 'Exchange' : 'Exchanges'}</div>
          </div>
        </div>
        <dl className="w-full space-y-2 text-sm @md:max-w-72">
          {totals.map(item => (
            <div key={item.key} className="flex items-center justify-between">
              <dt className="flex items-center gap-2 text-muted">
                <span className={`size-2 rounded-sm ${item.color}`} />{item.label}
              </dt>
              <dd className="font-medium tabular-nums">{item.count}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

export function ActivityChart({data}: {data: Dashboard}) {
  return (
    <Card className="flex min-w-0 flex-col">
      <CardHeader title="Daily exchanges"
        info="Each bar counts completed exchanges. Select a date for the breakdown. A dash marks a day outside available history."
        description={`History available ${timestamp.formatRange(new Date(data.effective_from), new Date(data.computed_at))} UTC`} />
      <CardContent className="flex flex-1 flex-col justify-center">
        <DailyChart label="Exchanges by day" rows={data.daily.map(activityDay)} />
      </CardContent>
    </Card>
  );
}
