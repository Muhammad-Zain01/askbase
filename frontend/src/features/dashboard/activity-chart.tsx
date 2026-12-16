import type {Dashboard} from '@/lib/api/dashboard';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

const series = [
  {key: 'answered', label: 'Answered', color: 'bg-success'},
  {key: 'conversation', label: 'Conversational', color: 'bg-muted'},
  {key: 'no_answer', label: 'Unanswered', color: 'bg-warning'},
] as const;

type Bucket = Dashboard['daily'][number];
const dateLabel = new Intl.DateTimeFormat('en', {month: 'short', day: 'numeric', timeZone: 'UTC'});
const timestamp = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'});

function total(row: Bucket) {
  return row.coverage === 'unavailable' ? null : row.answered + row.conversation + row.no_answer;
}

function Bars({rows}: {rows: Bucket[]}) {
  const peak = Math.max(1, ...rows.map(row => total(row) ?? 0));
  const first = rows[0];
  const last = rows.at(-1);
  return (
    <div aria-hidden className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-2xs text-muted tabular-nums">
      <div className="flex flex-col justify-between text-right"><span>{peak}</span><span>0</span></div>
      <div className="flex h-36 gap-px border-y border-border sm:gap-1">
        {rows.map(row => (
          <div key={row.day} className="flex min-w-0 flex-1 flex-col-reverse items-center">
            {row.coverage === 'unavailable' ? <div className="h-full w-full bg-surface-alt" /> :
              series.map(({key, color}) => <div key={key} className={`w-full max-w-10 ${color}`} style={{height: `${100 * row[key] / peak}%`}} />)}
          </div>
        ))}
      </div>
      {rows.length === 7 && (
        <div className="col-start-2 hidden grid-cols-7 gap-1 text-center sm:grid">
          {rows.map(row => <span key={row.day}>{dateLabel.format(new Date(row.day))}</span>)}
        </div>
      )}
      <div className={`col-start-2 flex justify-between ${rows.length === 7 ? 'sm:hidden' : ''}`}>
        {first && <span>{dateLabel.format(new Date(first.day))}</span>}
        <span>Day (UTC)</span>
        {last && <span>{dateLabel.format(new Date(last.day))}</span>}
      </div>
    </div>
  );
}

export function ActivityChart({data}: {data: Dashboard}) {
  return (
    <Card>
      <CardHeader title="Daily exchanges" description={`Retained activity from ${timestamp.format(new Date(data.effective_from))} to ${timestamp.format(new Date(data.computed_at))} UTC.`} />
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
          {series.map(item => <span key={item.key} className="inline-flex items-center gap-1.5"><span className={`size-2 rounded-sm ${item.color}`} />{item.label}</span>)}
          <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-sm border border-border bg-surface-alt" />Unavailable</span>
        </div>
        <Bars rows={data.daily} />
        <p className="text-xs text-muted">Today is partial. Shaded days fall outside the available history. Each conversation counts once across the period.</p>
      </CardContent>
      <details className="border-t border-border">
        <summary className="focus-ring cursor-pointer px-(--pad) py-3 text-sm font-medium">Daily values</summary>
        <Table stack aria-label="Daily exchanges in UTC">
          <TableHead><TableRow>
            <TableHeaderCell>Date (UTC)</TableHeaderCell>
            <TableHeaderCell>Coverage</TableHeaderCell>
            {series.map(item => <TableHeaderCell key={item.key}>{item.label}</TableHeaderCell>)}
          </TableRow></TableHead>
          <TableBody>
            {data.daily.map(row => (
              <TableRow key={row.day}>
                <TableCell data-label="Date (UTC)">{row.day}</TableCell>
                <TableCell data-label="Coverage" className="capitalize">{row.coverage}</TableCell>
                {series.map(({key, label}) => <TableCell key={key} data-label={label}>{row[key] ?? '—'}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
    </Card>
  );
}
