import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import type {DashboardDays} from '@/lib/api/dashboard';
import {getUsage, type Usage, type UsageBucket} from '@/lib/api/usage';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {AttemptChart} from './attempt-chart';
import {DailyChart} from './daily-chart';
import {costDay, costCoverage, decimal, missingPrices} from './usage-days';

const timestamp = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'});

function Amounts({row, basis}: {row: UsageBucket; basis: 'estimated' | 'reported'}) {
  const amounts = row.amounts.filter(item => item[basis] !== null);
  return amounts.length ? amounts.map(item => (
    <div className="break-all tabular-nums" key={item.currency}>
      {decimal(item[basis])} {item.currency}
    </div>
  )) : '—';
}

const groups = [
  {value: 'operations', label: 'Operation'},
  {value: 'channels', label: 'Channel'},
  {value: 'providers', label: 'Provider'},
  {value: 'models', label: 'Model'},
  {value: 'daily', label: 'Day (UTC)'},
] as const;

function UsageDetails({data}: {data: Usage}) {
  const [group, setGroup] = useState<typeof groups[number]>(groups[0]);
  const daily = group.value === 'daily';
  const rows = daily ? data.daily.toReversed() : data[group.value].toSorted((a, b) => b.attempts - a.attempts);
  return (
    <div className="space-y-4">
      <Select aria-label="Group by" prefix="Group by" value={group.value} options={[...groups]}
        onValueChange={value => setGroup(groups.find(item => item.value === value) ?? groups[0])} />
      {data.gap && <p role="status" className="text-xs text-warning">Recording was interrupted. Some attempts may be missing.</p>}
      <ul aria-label={group.label} className="divide-y divide-border text-sm tabular-nums">
        {rows.map(row => {
          const coverage = daily && costCoverage(row, data);
          const missing = missingPrices(row);
          return (
            <li key={row.label} className="space-y-2 py-4 first:pt-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 break-words font-medium">{row.label.replaceAll('_', ' ')}</span>
                {coverage === 'partial' && <Badge>Partial day</Badge>}
                <span className="ml-auto text-xs text-muted">
                  {coverage === 'unavailable' ? 'Before tracking began' : pluralize(row.attempts, 'attempt')}
                </span>
              </div>
              {coverage !== 'unavailable' && row.attempts > 0 && <>
                <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-alt">
                  <div className="h-full rounded-full bg-primary" style={{width: row.attempts / data.total.attempts * 100 + '%'}} />
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
                  {(['reported', 'estimated'] as const).map(basis => row[basis] > 0 && (
                    <div key={basis}><span className="capitalize">{basis}</span><Amounts row={row} basis={basis} /></div>
                  ))}
                  {row.free > 0 && <span>{row.free} free</span>}
                  {missing > 0 && <span className="text-warning">{pluralize(missing, 'missing price')}</span>}
                  {row.uncertain > 0 && <span>{pluralize(row.uncertain, 'uncertain outcome')}</span>}
                </div>
              </>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Trend({data}: {data: Usage}) {
  const [choice, setChoice] = useState<string>();
  const currency = choice ?? data.total.amounts[0]?.currency;
  if (!currency) return <AttemptChart data={data} />;
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium">Daily spend · {currency}</h4>
        {data.total.amounts.length > 1 && (
          <Select aria-label="Chart currency" className="h-8 w-auto" value={currency} onValueChange={setChoice}
            options={data.total.amounts.map(({currency}) => ({value: currency, label: currency}))} />
        )}
      </div>
      <DailyChart grouped key={currency} label={'Daily spend in ' + currency} rows={data.daily.map(row => costDay(row, data, currency))} />
    </div>
  );
}

export function UsageCard({days}: {days: DashboardDays}) {
  const org = useOrgId();
  const {data, error, reload} = useResource(`usage:${org}:${days}`, signal => getUsage(org, days, signal));
  if (error) return <Alert title="Could not load usage" tone="danger"
    action={<Button variant="outline" size="sm" onClick={reload}>Retry usage</Button>}>{error}</Alert>;
  if (!data) return <Skeleton className="h-32" role="status" aria-label="Loading usage" />;
  const {total} = data;
  return (
    <Card role="region" aria-label="Usage and spend" className="min-w-0">
      <CardHeader title="Usage and spend" description={`Tracking since ${timestamp.format(new Date(data.tracking_since))} UTC`}
        info="Reported amounts come from providers. Estimates use configured rates. A dash means no amount was recorded. Shared hosting costs and missing prices are excluded."
        actions={<>
          {data.partial && <Badge tone="warning">Partial coverage</Badge>}
          {total.attempts > 0 && (
            <Sheet>
              <SheetTrigger asChild><Button size="sm" variant="outline">Usage details</Button></SheetTrigger>
              <SheetContent title="Usage details" description={`Share of ${pluralize(total.attempts, 'recorded attempt')} over the last ${days} days.`}>
                <UsageDetails data={data} />
              </SheetContent>
            </Sheet>
          )}
        </>} />
      <CardContent className="space-y-3">
        {data.gap && <p role="status">Recording was interrupted. Some attempts may be missing.</p>}
        {!total.attempts ? <p className="text-sm text-muted">No usage recorded in this period.</p> : <>
          {total.amounts.length > 0 && <div className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
            <div><div className="text-xs text-muted">Attempts</div>
              <div className="font-semibold tabular-nums">{total.attempts} · {total.local} local</div></div>
            {(['reported', 'estimated'] as const).map(basis => <div key={basis}>
              <div className="flex items-center gap-1.5 text-xs capitalize text-muted">
                <span className={`size-2 rounded-sm ${basis === 'reported' ? 'bg-primary' : 'bg-muted'}`} />
                {basis} ({total[basis]})
              </div>
              <div className="font-semibold"><Amounts row={total} basis={basis} /></div>
            </div>)}
          </div>}
          <Trend data={data} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted tabular-nums empty:hidden">
            {!total.amounts.length && total.free !== total.attempts && <span>Spend unavailable</span>}
            {total.free > 0 && <span>{total.free} free</span>}
            {total.unpriced > 0 && <span>{total.unpriced} unpriced</span>}
            {total.incomplete > 0 && <span>{total.incomplete} incomplete</span>}
            {total.uncertain > 0 && <span>{pluralize(total.uncertain, 'uncertain outcome')}</span>}
            {total.withdrawn > 0 && <span>{total.withdrawn} pending price correction</span>}
          </div>
        </>}
      </CardContent>
    </Card>
  );
}
