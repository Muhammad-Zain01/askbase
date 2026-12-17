import {useOrgId} from '@/features/organizations/organization-context';
import type {DashboardDays} from '@/lib/api/dashboard';
import {getUsage, type Usage, type UsageBucket} from '@/lib/api/usage';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

const timestamp = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'});

function Amounts({row, basis}: {row: UsageBucket; basis: 'estimated' | 'reported'}) {
  const amounts = row.amounts.filter(item => item[basis] !== null);
  return amounts.length ? amounts.map(item => (
    <div className="break-all tabular-nums" key={item.currency}>
      {item[basis]?.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1')} {item.currency}
    </div>
  )) : '—';
}

function Breakdown({title, rows, since}: {title: string; rows: UsageBucket[]; since?: string}) {
  return (
    <details className="border-t border-border">
      <summary className="focus-ring cursor-pointer px-(--pad) py-3 text-sm font-medium">{title}</summary>
      <Table stack aria-label={title}>
        <TableHead><TableRow>
          {['Group', 'Attempts', 'Reported', 'Estimated', 'Free', 'Missing price'].map(name =>
            <TableHeaderCell key={name}>{name}</TableHeaderCell>)}
        </TableRow></TableHead>
        <TableBody>
          {rows.map(row => {
            const unavailable = since && Date.parse(row.label) + 86400000 <= Date.parse(since);
            return (
              <TableRow key={row.label}>
                <TableCell className="break-words">{row.label.replaceAll('_', ' ')}</TableCell>
                {unavailable ? <TableCell colSpan={5}>Before tracking began</TableCell> : <>
                  <TableCell data-label="Attempts">{row.attempts}</TableCell>
                  <TableCell data-label="Reported"><Amounts row={row} basis="reported" /></TableCell>
                  <TableCell data-label="Estimated"><Amounts row={row} basis="estimated" /></TableCell>
                  <TableCell data-label="Free">{row.free}</TableCell>
                  <TableCell data-label="Missing price">{row.incomplete + row.unpriced + row.withdrawn}</TableCell>
                </>}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </details>
  );
}

function Trend({data}: {data: Usage}) {
  return data.total.amounts.map(({currency}) => {
    const amounts = data.daily.map(row => row.amounts.find(value => value.currency === currency));
    const peak = Math.max(...amounts.map(item => Number(item?.reported ?? 0) + Number(item?.estimated ?? 0)));
    if (!peak) return null;
    return (
      <div key={currency} aria-hidden className="space-y-1 text-xs text-muted">
        <div>Daily spend · {currency}</div>
        <div className="flex h-16 items-end gap-1 border-b border-border">
          {amounts.map((item, i) => <div key={i} className="flex h-full min-w-0 flex-1 flex-col-reverse">
            <div className="bg-primary" style={{height: 100 * Number(item?.reported ?? 0) / peak + '%'}} />
            <div className="bg-muted" style={{height: 100 * Number(item?.estimated ?? 0) / peak + '%'}} />
          </div>)}
        </div>
        <div className="flex justify-between"><span>{data.daily[0]?.label}</span><span>{data.daily.at(-1)?.label}</span></div>
      </div>
    );
  });
}

export function UsageCard({days}: {days: DashboardDays}) {
  const org = useOrgId();
  const {data, error, reload} = useResource(`usage:${org}:${days}`, signal => getUsage(org, days, signal));
  if (error) return <Alert title="Could not load usage" tone="danger"
    action={<Button variant="outline" size="sm" onClick={reload}>Retry usage</Button>}>{error}</Alert>;
  if (!data) return <Skeleton className="h-32" role="status" aria-label="Loading usage" />;
  const {total} = data;
  return (
    <Card role="region" aria-label="Usage and spend">
      <CardHeader title="Usage and spend" description={`Tracking since ${timestamp.format(new Date(data.tracking_since))} UTC.`}
        actions={data.partial && <Badge tone="warning">Partial coverage</Badge>} />
      <CardContent className="space-y-3">
        {data.gap && <p role="status">Recording was interrupted. Some attempts may be missing.</p>}
        {!total.attempts ? <p className="text-sm text-muted">No usage recorded in this period.</p> : <>
          <div className="flex flex-wrap gap-x-10 gap-y-3 text-sm">
            <div><div className="text-xs text-muted">Attempts</div>
              <div className="font-semibold tabular-nums">{total.attempts} · {total.local} local</div></div>
            {(['reported', 'estimated'] as const).map(basis => <div key={basis}>
              <div className="flex items-center gap-1.5 text-xs capitalize text-muted">
                <span className={`size-2 rounded-sm ${basis === 'reported' ? 'bg-primary' : 'bg-muted'}`} />
                {basis} ({total[basis]})
              </div>
              <div className="font-semibold"><Amounts row={total} basis={basis} /></div>
            </div>)}
          </div>
          <p className="text-xs text-muted tabular-nums">
            {total.free} free · {total.unpriced} unpriced · {total.incomplete} incomplete · {pluralize(total.uncertain, 'uncertain outcome')}
            {total.withdrawn > 0 && ` · ${total.withdrawn} pending price correction`}
          </p>
          <Trend data={data} />
          <p className="text-xs text-muted">Today is partial. Amounts exclude missing prices and shared hosting costs.</p>
        </>}
      </CardContent>
      {total.attempts > 0 && <>
        <Breakdown title="Daily spend (UTC)" rows={data.daily} since={data.tracking_since} />
        <Breakdown title="By operation" rows={data.operations} />
        <Breakdown title="By channel" rows={data.channels} />
        <Breakdown title="By provider" rows={data.providers} />
        <Breakdown title="By model" rows={data.models} />
      </>}
    </Card>
  );
}
