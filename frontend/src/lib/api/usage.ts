import {z} from 'zod';
import type {DashboardDays} from './dashboard';
import {orgBase, request} from './http';

const count = z.int().nonnegative();
const amount = z.string().regex(/^\d{1,48}(?:\.\d{1,18})?$/).nullable();
const spend = z.strictObject({
  currency: z.string().regex(/^(?:[A-Z]{3}|credits)$/),
  reported: amount, estimated: amount,
}).refine(row => row.reported !== null || row.estimated !== null);

const bucket = z.strictObject({
  label: z.string().min(1).max(128), attempts: count, local: count, reported: count, estimated: count,
  free: count, unpriced: count, incomplete: count, withdrawn: count, uncertain: count, amounts: z.array(spend),
}).refine(row =>
  row.attempts === row.reported + row.estimated + row.free + row.unpriced + row.incomplete + row.withdrawn
  && row.local <= row.attempts && row.uncertain <= row.attempts
  && new Set(row.amounts.map(a => a.currency)).size === row.amounts.length
  && (row.reported > 0) === row.amounts.some(a => a.reported !== null)
  && (row.estimated > 0) === row.amounts.some(a => a.estimated !== null));

export type UsageBucket = z.infer<typeof bucket>;

// Match the ledger's numeric scale. Floating point would lose tiny charges in large totals.
function sums(rows: UsageBucket[]) {
  const totals = new Map<string, bigint>();
  for (const row of rows) {
    for (const value of row.amounts) {
      for (const basis of ['reported', 'estimated'] as const) {
        const raw = value[basis];
        if (raw === null || !amount.safeParse(raw).success) continue;
        const [whole, fraction = ''] = raw.split('.');
        const key = value.currency + basis;
        const units = BigInt(whole + fraction.padEnd(18, '0'));
        totals.set(key, (totals.get(key) ?? 0n) + units);
      }
    }
  }
  return totals;
}

const groups = z.array(bucket).max(128);
const usage = z.strictObject({
  days: z.literal([7, 30]), timezone: z.literal('UTC'), requested_from: z.iso.datetime(),
  tracking_since: z.iso.datetime(), computed_at: z.iso.datetime(), gap: z.boolean(), partial: z.boolean(),
  total: bucket, daily: z.array(bucket).max(30), providers: groups, operations: groups, channels: groups, models: groups,
}).refine(data => {
  const start = Date.parse(data.requested_from);
  if (data.daily.length !== data.days || data.daily.some((row, i) => Date.parse(row.label) !== start + i * 86400000)) return false;
  const expected = sums([data.total]);
  return [data.daily, data.providers, data.operations, data.channels, data.models].every(rows => {
    const totals = sums(rows);
    return new Set(rows.map(row => row.label)).size === rows.length
      && rows.reduce((n, row) => n + row.attempts, 0) === data.total.attempts
      && totals.size === expected.size && [...totals].every(([key, value]) => value === expected.get(key));
  });
});

export type Usage = z.infer<typeof usage>;

export function getUsage(orgId: string, days: DashboardDays, signal?: AbortSignal) {
  return request(`${orgBase(orgId)}/dashboard/usage?days=${days}`, {}, usage.refine(data => data.days === days), signal);
}
