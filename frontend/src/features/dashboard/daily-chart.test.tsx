import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import type {UsageBucket} from '@/lib/api/usage';
import {activityDay} from './activity-days';
import {DailyChart} from './daily-chart';
import {attemptDay, costDay} from './usage-days';

const period = {tracking_since: '2026-12-14T13:30:00Z', computed_at: '2026-12-16T05:00:00Z', gap: false};
const empty: UsageBucket = {
  label: '2026-12-15', attempts: 0, local: 0, reported: 0, estimated: 0, free: 0, unpriced: 0,
  incomplete: 0, withdrawn: 0, uncertain: 0, amounts: [],
};

it('distinguishes unretained days from full zero days and partial results', () => {
  const days = [
    activityDay({day: '2026-12-14', coverage: 'unavailable', answered: null, conversation: null, no_answer: null, conversations: null, up: null, down: null}),
    activityDay({day: '2026-12-15', coverage: 'full', answered: 0, conversation: 0, no_answer: 0, conversations: 0, up: 0, down: 0}),
    activityDay({day: '2026-12-16', coverage: 'partial', answered: 2, conversation: 1, no_answer: 0, conversations: 2, up: 1, down: 0}),
  ];
  const html = renderToStaticMarkup(<DailyChart axis rows={days} label="Exchanges by day" />);
  expect(html).toContain('Unavailable, Outside retained history"');
  expect(html).toContain('Full day, 0 exchanges, Answered 0');
  expect(html).toContain('Partial day, 3 exchanges, Answered 2, Conversational 1, Unanswered 0');
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  // Today is not over, so its bar is striped. The bar of a zero day is a hairline and an unretained day has none.
  expect(html).toContain('hatch-strong');
  expect(html).toContain('>–</span>');
  expect(html).not.toContain('NaN');
});

it('labels both partial UTC boundaries and keeps untracked dates distinct from no attempts', () => {
  const days = [13, 14, 15, 16].map(day => costDay({...empty, label: '2026-12-' + day}, period, 'USD'));
  expect(days.map(row => row.coverage)).toEqual(['unavailable', 'partial', 'full', 'partial']);
  expect(days[0]?.summary).toBe('Before tracking began');
  expect(days[2]?.summary).toBe('0 attempts');
  expect(days.every(row => row.series.every(part => part.value === null))).toBe(true);
});

it('retains true zeros and exact priced portions while warning about unavailable costs', () => {
  const bucket = {...empty, attempts: 7, reported: 1, estimated: 1, unpriced: 1, incomplete: 1, withdrawn: 1, free: 2, uncertain: 1,
    amounts: [{currency: 'USD', reported: '0.000', estimated: '0.000000000000000001'}]};
  const day = costDay(bucket, period, 'USD');
  expect(day.series.map(part => part.value)).toEqual(['0', '0.000000000000000001']);
  expect(day.warning).toBe('3 missing prices · 1 uncertain outcome');
  expect(day.summary).toContain('2 free');
  const other = costDay(bucket, period, 'EUR');
  expect(other.summary).toContain('No EUR amount');
  expect(other.series.every(part => part.value === null)).toBe(true);
  expect(costDay({...empty, attempts: 1, unpriced: 1}, period, 'USD').warning).toBe('1 missing price');
  expect(costDay(empty, {...period, gap: true}, 'USD').warning).toContain('Possible recording gap');
});

it('plots recorded work when no prices exist and leaves earlier dates unavailable', () => {
  const row = {...empty, label: '2026-12-16', attempts: 20, local: 7, unpriced: 20};
  const day = attemptDay(row, period);
  expect(day.summary).toBe('20 attempts');
  expect(day.series.map(item => item.value)).toEqual(['7', '13']);
  expect(day.coverage).toBe('partial');
  expect(attemptDay({...empty, label: '2026-12-13'}, period).series.every(item => item.value === null)).toBe(true);
  expect(attemptDay(empty, period).series.map(item => item.value)).toEqual(['0', '0']);
  expect(attemptDay({...row, unpriced: 0, free: 20}, period)).toEqual(day);
});
