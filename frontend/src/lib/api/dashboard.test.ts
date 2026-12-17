import {afterEach, expect, it, vi} from 'vitest';
import {getDashboard} from './dashboard';

const summary = {
  days: 7, timezone: 'UTC', requested_from: '2026-12-10T00:00:00Z', effective_from: '2026-12-10T00:00:00Z',
  computed_at: '2026-12-16T12:00:00Z', active_conversations: 1, completed: 1, unanswered: 0,
  up: 0, down: 0, published: false, release: null, pinned: false,
  daily: Array.from({length: 7}, (_, i) => ({
    day: '2026-12-' + (10 + i), coverage: i === 6 ? 'partial' : 'full',
    answered: Number(i === 6), conversation: 0, no_answer: 0,
  })),
};

afterEach(() => { vi.restoreAllMocks(); });

it('requests one complete scoped summary and passes cancellation through', async () => {
  const signal = new AbortController().signal;
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(summary));
  expect(await getDashboard('a/b', 7, signal)).toEqual(summary);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith('/api/v1/orgs/a%2Fb/dashboard?days=7', {signal});
});

it.each([
  {days: 30}, {daily: []}, {up: -1}, {down: null}, {published: undefined}, {pinned: true}, {release: 0}, {release: undefined},
  {computed_at: 'bad'}, {active_conversations: 2}, {completed: 2}, {private_text: 'marker'},
  {daily: summary.daily.map(row => ({...row, coverage: 'unavailable'}))},
])('rejects incomplete or inconsistent summaries %#', async (overrides) => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({...summary, ...overrides}));
  await expect(getDashboard('a', 7)).rejects.toThrow(/does not understand/);
});
