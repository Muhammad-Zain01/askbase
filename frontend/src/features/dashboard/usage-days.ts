import type {Usage, UsageBucket} from '@/lib/api/usage';
import {pluralize} from '@/lib/format';
import type {ChartDay} from './daily-chart';

type TrackingWindow = Pick<Usage, 'tracking_since' | 'computed_at' | 'gap'>;

export function decimal(value: string | null) {
  return value?.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1') ?? null;
}

export function missingPrices(row: UsageBucket) {
  return row.incomplete + row.unpriced + row.withdrawn;
}

export function costCoverage(row: UsageBucket, period: TrackingWindow) {
  const start = Date.parse(row.label);
  const end = start + 86_400_000;
  const since = Date.parse(period.tracking_since);
  if (end <= since && !row.attempts) return 'unavailable';
  return start < since || end > Date.parse(period.computed_at) ? 'partial' : 'full';
}

export function costDay(row: UsageBucket, period: TrackingWindow, currency: string): ChartDay {
  const coverage = costCoverage(row, period);
  const amount = row.amounts.find(item => item.currency === currency);
  const missing = missingPrices(row);
  const details = [];
  if (coverage === 'unavailable') details.push('Before tracking began');
  else {
    details.push(pluralize(row.attempts, 'recorded attempt'));
    if (row.free) details.push(row.free + ' free');
    if (!amount && row.attempts > row.free) details.push('No ' + currency + ' amount');
  }
  // A recording gap is known for the window only. Don't attribute it to a particular date.
  const warnings = [];
  if (missing) warnings.push(pluralize(missing, 'missing price'));
  if (row.uncertain) warnings.push(pluralize(row.uncertain, 'uncertain outcome'));
  if (period.gap && coverage !== 'unavailable') warnings.push('Possible recording gap');
  return {
    day: row.label, coverage, summary: details.join(' · '), warning: warnings.join(' · '),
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
    day: row.label, coverage,
    summary: tracked ? pluralize(row.attempts, 'recorded attempt') : 'Before tracking began',
    series: [
      {label: 'Local', color: 'bg-muted', value: tracked ? String(row.local) : null},
      {label: 'Other', color: 'bg-primary', value: tracked ? String(row.attempts - row.local) : null},
    ],
  };
}
