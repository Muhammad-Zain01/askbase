import {afterEach, expect, it, vi} from 'vitest';
import {getUsage} from './usage';

const amount = {currency: 'USD', estimated: '0.002900000000000000', reported: null};
const bucket = {
  attempts: 1, local: 0, reported: 0, estimated: 1, free: 0, incomplete: 0, uncertain: 0, unpriced: 0,
  withdrawn: 0, amounts: [amount],
};
const summary = {
  days: 7, timezone: 'UTC', requested_from: '2026-12-10T00:00:00Z', tracking_since: '2026-12-01T00:00:00Z',
  computed_at: '2026-12-16T12:00:00Z', partial: false, gap: false,
  total: {...bucket, attempts: 7, estimated: 7, amounts: [{...amount, estimated: '0.0203'}], label: 'Total'},
  daily: Array.from({length: 7}, (_, i) => ({...bucket, label: '2026-12-' + (10 + i)})),
};

const data = {...summary, providers: [summary.total], models: [summary.total], operations: [summary.total], channels: [summary.total]};
afterEach(() => { vi.restoreAllMocks(); });

it('loads the selected period once, with cancellation and exact decimal strings', async () => {
  const signal = new AbortController().signal;
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(data));
  expect(await getUsage('a/b', 7, signal)).toEqual(data);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/v1/orgs/a%2Fb/dashboard/usage?days=7', {signal});
});

it.each([
  {daily: []}, {days: 30}, {partial: null}, {gap: undefined}, {total: {...data.total, local: 10}},
  {total: {...data.total, amounts: [{...amount, estimated: 0.0203}]}}, {user_id: 'private'},
  {models: [{...data.total, attempts: 6}]}, {operations: [{...data.total, amounts: [amount]}]},
])('rejects malformed counts or charges %#', async patch => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({...data, ...patch}));
  await expect(getUsage('a', 7)).rejects.toThrow(/does not understand/);
});

it.each(['unpriced', 'free'] as const)('preserves all-%s usage without inventing charges', async basis => {
  const total = {...data.total, estimated: 0, [basis]: 7, amounts: []};
  const daily = data.daily.map(row => ({...row, estimated: 0, [basis]: 1, amounts: []}));
  const response = {...data, total, daily, partial: basis === 'unpriced',
    providers: [total], channels: [total], models: [total], operations: [total]};
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(response));
  expect(await getUsage('a', 7)).toEqual(response);
});
