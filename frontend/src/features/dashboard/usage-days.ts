import type {Usage, UsageBucket} from '@/lib/api/usage';
import {pluralize} from '@/lib/format';
import type {ChartDay} from './daily-chart';

type TrackingWindow = Pick<Usage, 'tracking_since' | 'computed_at' | 'gap'>;

export function decimal(value: string | null) {
  return value?.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1') ?? null;
}

const cents = new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const small = new Intl.NumberFormat('en-US', {maximumSignificantDigits: 3});

/** An amount cut for a card or a row. The exact value stays in the card's detail, the panel's total and each day. */
export function shortAmount(value: string) {
  const amount = Number(value);
  if (amount === 0) return '0';
  return amount >= 0.1 ? cents.format(amount) : amount < 0.0001 ? '<0.0001' : small.format(amount);
}

export function missingPrices(row: UsageBucket) {
  return row.incomplete + row.unpriced + row.withdrawn;
}

/** The parts of the period that no amount covers, in a few words. Empty when every attempt has a price or was free. */
export function costWarning(row: UsageBucket) {
  const missing = missingPrices(row);
  return [missing && pluralize(missing, 'missing price'), row.uncertain && pluralize(row.uncertain, 'uncertain outcome')].filter(Boolean).join(' · ');
}

export const bases = ['reported', 'estimated'] as const;
export type Basis = typeof bases[number];

export interface Amount {currency: string; basis: Basis; value: string}

/** Every amount of a row on its own. Reported and estimated money and different currencies are never added together. */
export const amountsOf = (row: UsageBucket): Amount[] => row.amounts.flatMap(item => bases.flatMap(basis => {
  const value = decimal(item[basis]);
  return value === null ? [] : [{currency: item.currency, basis, value}];
}));

/** 'USD', or 'USD est.' for money worked out from the configured rates. */
export const unitOf = ({currency, basis}: Pick<Amount, 'currency' | 'basis'>) => basis === 'estimated' ? `${currency} est.` : currency;

export function costCoverage(row: UsageBucket, period: TrackingWindow) {
  const start = Date.parse(row.label);
  const end = start + 86_400_000;
  const since = Date.parse(period.tracking_since);
  if (end <= since && !row.attempts) return 'unavailable';
  return start < since || end > Date.parse(period.computed_at) ? 'partial' : 'full';
}

const untracked = 'Before tracking began';

export function costDay(row: UsageBucket, period: TrackingWindow, currency: string): ChartDay {
  const coverage = costCoverage(row, period);
  const amount = row.amounts.find(item => item.currency === currency);
  const details = [];
  if (coverage === 'unavailable') details.push(untracked);
  else {
    details.push(pluralize(row.attempts, 'attempt'));
    if (row.free) details.push(row.free + ' free');
    if (!amount && row.attempts > row.free) details.push('No ' + currency + ' amount');
  }
  // A recording gap is known for the window only. Don't attribute it to a particular date.
  const warnings = [costWarning(row), period.gap && coverage !== 'unavailable' && 'Possible recording gap'].filter(Boolean);
  return {
    day: row.label, coverage, summary: details.join(' · '), note: details.join(' · '), warning: warnings.join(' · '),
    series: [
      {label: 'Reported', color: 'bg-primary', value: decimal(amount?.reported ?? null)},
      {label: 'Estimated', color: 'bg-muted', value: decimal(amount?.estimated ?? null)},
    ],
  };
}

/** Counts are independent of price coverage. Never convert an untracked day to zero. */
export function attemptDay(row: UsageBucket, period: TrackingWindow): ChartDay {
  const coverage = costCoverage(row, period);
  const tracked = coverage !== 'unavailable';
  return {
    day: row.label, coverage, note: tracked ? undefined : untracked,
    summary: tracked ? pluralize(row.attempts, 'attempt') : untracked,
    series: [
      {label: 'Local', color: 'bg-muted', value: tracked ? String(row.local) : null},
      {label: 'Other', color: 'bg-primary', value: tracked ? String(row.attempts - row.local) : null},
    ],
  };
}
