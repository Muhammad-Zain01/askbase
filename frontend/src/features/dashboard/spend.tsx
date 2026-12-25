import {Wallet} from 'lucide-react';
import {useState} from 'react';
import type {Usage, UsageBucket} from '@/lib/api/usage';
import {pluralize} from '@/lib/format';
import type {Resource} from '@/lib/use-resource';
import {Button} from '@/ui/button';
import {InfoTip} from '@/ui/info-tip';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {Skeleton} from '@/ui/skeleton';
import {Tile} from '@/ui/tile';
import {DailyChart} from './daily-chart';
import {cardAction, Stat} from './stat';
import {Trend} from './trend';
import {amountsOf, attemptDay, bases, costCoverage, costDay, costWarning, missingPrices, shortAmount, unitOf} from './usage-days';
import {usageName} from './usage-names';

const timestamp = new Intl.DateTimeFormat('en', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC'});
const groups = [
  {value: 'channels', label: 'Channel'},
  {value: 'models', label: 'Model'},
  {value: 'providers', label: 'Provider'},
  {value: 'operations', label: 'Operation'},
] as const;
const ALL_FREE = 'All free';
type Group = typeof groups[number]['value'];

/** The one thing about the total that must not be missed. The panel lists them all. */
function spendNote(data: Usage) {
  const {total} = data;
  const missing = missingPrices(total);
  if (!total.attempts) return data.gap ? 'Recording gap' : undefined;
  if (!total.amounts.length) return total.free === total.attempts ? ALL_FREE : 'Spend unavailable';
  if (missing) return pluralize(missing, 'missing price');
  return total.uncertain ? pluralize(total.uncertain, 'uncertain outcome') : data.gap ? 'Recording gap' : undefined;
}

/** What the period cost. The card opens the panel with the costs. Without any price it counts attempts instead. */
export function SpendCard({usage: {data, error, reload}}: {usage: Resource<Usage>}) {
  if (error) return (
    <Tile role="alert" className="min-h-41.5 items-start justify-between">
      <div><h2 className="text-sm font-medium">Spend</h2><p className="text-xs text-danger">Could not load usage</p></div>
      <Button variant="outline" size="sm" onClick={reload}>Retry usage</Button>
    </Tile>
  );
  if (!data) return <Skeleton className="min-h-41.5 rounded-xl" role="status" aria-label="Loading usage" />;
  const {total} = data;
  const note = spendNote(data);
  const amounts = amountsOf(total);
  const first = amounts[0];
  const values = data.daily.map(row => costCoverage(row, data) === 'unavailable' ? null
    : first ? Number(row.amounts.find(item => item.currency === first.currency)?.[first.basis] ?? 0) : row.attempts);
  const detail = !total.attempts ? 'No usage recorded in this period'
    : [...amounts.map(item => `${item.value} ${unitOf(item)}`), pluralize(total.attempts, 'attempt')].join(' · ');
  // The panel stays outside the card: focus inside it would otherwise open the card's own detail.
  return (
    <Sheet>
      <Stat icon={Wallet} label="Spend" title={total.attempts > 0 ? <SheetTrigger className={cardAction}>Spend</SheetTrigger> : undefined}
        detail={detail} note={note === undefined ? note : {text: note, warning: note !== ALL_FREE}}
        value={first ? shortAmount(first.value) : total.attempts ? total.attempts.toLocaleString('en-US') : '—'}
        unit={first ? unitOf(first) + (amounts.length > 1 ? ` +${amounts.length - 1} more` : '') : total.attempts ? total.attempts === 1 ? 'attempt' : 'attempts' : undefined}>
        <Trend running values={values} />
      </Stat>
      <SheetContent className="w-110" title="Spend" description={`Costs of the last ${data.days} days.`}><SpendDetails data={data} /></SheetContent>
    </Sheet>
  );
}

function SpendDetails({data}: {data: Usage}) {
  const {total} = data;
  const [currency, setCurrency] = useState(total.amounts[0]?.currency);
  const [group, setGroup] = useState<Group>('channels');
  const amounts = amountsOf(total);
  // A basis the period never used says nothing, so it is left out of the chart's card.
  const used = bases.filter(basis => total.amounts.some(item => item.currency === currency && item[basis] !== null));
  const days = data.daily.map(row => currency === undefined ? attemptDay(row, data) : {
    ...costDay(row, data, currency), series: costDay(row, data, currency).series.filter((_, index) => used.includes(bases[index]!)),
  });
  // Without a single amount, "Spend unavailable" already says that every price is missing.
  const uncertain = total.uncertain > 0 && pluralize(total.uncertain, 'uncertain outcome');
  const warnings = [amounts.length ? costWarning(total) : uncertain, data.gap && 'Recording was interrupted. Some attempts may be missing.'].filter(Boolean).join(' · ');
  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div className="min-w-0 space-y-1">
            {amounts.length === 0 && <p className="text-base font-semibold">{total.free === total.attempts ? ALL_FREE : 'Spend unavailable'}</p>}
            {amounts.map(item => (
              <p key={item.currency + item.basis} className="font-semibold tabular-nums">
                <span className={`${amounts.length > 1 ? 'text-xl' : 'text-3xl'} break-all tracking-tight`}>{item.value}</span>{' '}
                <span className="text-base font-medium text-muted">{unitOf(item)}</span>
              </p>
            ))}
          </div>
          <p className="flex items-center gap-1 pb-1 text-xs text-muted tabular-nums">
            {pluralize(total.attempts, 'attempt')}{total.free > 0 && total.free < total.attempts && ` · ${total.free} free`}
            <InfoTip label="spend">
              Tracking since {timestamp.format(new Date(data.tracking_since))} UTC. Amounts come from providers. Those marked est. are worked out from the configured rates. Missing prices and shared hosting costs are left out. A dash is a day without a recorded amount.
            </InfoTip>
          </p>
        </div>
        {warnings && <p className="mt-1 text-xs text-warning">{warnings}</p>}
      </div>
      {total.amounts.length > 1 && (
        <Select aria-label="Currency" prefix="Currency" value={currency!} onValueChange={setCurrency}
          options={total.amounts.map(item => ({value: item.currency, label: item.currency}))} />
      )}
      <DailyChart key={currency} money={currency !== undefined} className="min-h-47" label={currency === undefined ? 'Attempts by day' : `Daily spend in ${currency}`} rows={days} />
      <Segmented aria-label="Group by" value={group} onValueChange={setGroup} options={[...groups]} className="flex [&>button]:flex-1 [&>button]:px-2" />
      <SpendRows rows={data[group]} group={group} currency={currency} />
    </div>
  );
}

/** The groups by cost in the chosen currency, or by attempts when nothing has a price. The bars compare with the first. */
function SpendRows({rows, group, currency}: {rows: UsageBucket[]; group: Group; currency: string | undefined}) {
  const listed = rows.filter(row => row.attempts > 0).map(row => {
    const amounts = amountsOf(row).filter(item => item.currency === currency);
    return {row, amounts, size: currency === undefined ? row.attempts : amounts.reduce((sum, item) => sum + Number(item.value), 0)};
  }).toSorted((a, b) => b.size - a.size || b.row.attempts - a.row.attempts);
  const peak = listed[0]?.size ?? 0;
  return (
    <ul aria-label={groups.find(item => item.value === group)!.label} className="divide-y divide-border text-sm tabular-nums">
      {listed.map(({row, amounts, size}) => {
        const warning = currency !== undefined && costWarning(row);
        return (
          <li key={row.label} className="py-3 first:pt-0">
            <div className="flex justify-between gap-3 font-medium">
              <span className="min-w-0 break-words">{usageName(group, row.label)}</span>
              <span className="shrink-0 text-right">
                {amounts.map(item => <span key={item.basis} title={`${item.value} ${unitOf(item)}`} className="block">{shortAmount(item.value)}{item.basis === 'estimated' && <span className="font-normal text-muted"> est.</span>}</span>)}
                {!amounts.length && <span className={currency === undefined ? undefined : 'text-xs font-normal text-muted'}>{pluralize(row.attempts, 'attempt')}</span>}
              </span>
            </div>
            <div aria-hidden className="mt-2 h-1.5 rounded-full bg-background">
              {size > 0 && <div className="h-full min-w-1 rounded-full bg-primary" style={{width: size / peak * 100 + '%'}} />}
            </div>
            {warning && <p className="mt-1.5 text-2xs text-warning">{warning}</p>}
          </li>
        );
      })}
    </ul>
  );
}
