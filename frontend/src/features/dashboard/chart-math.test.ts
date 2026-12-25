import {expect, it} from 'vitest';
import type {Dashboard} from '@/lib/api/dashboard';
import {axisStep, helpfulShare, shares} from './chart-math';

it.each([[0, 1], [2, 1], [4, 2], [58, 20], [61, 50], [1000, 500]])('puts a peak of %i under three even steps of %i', (peak, step) => {
  expect(axisStep(peak)).toBe(step);
  expect(step * 3).toBeGreaterThanOrEqual(peak);
});

it('keeps a tiny reply status visible and fills the half ring', () => {
  const [answered, none, few] = shares([999, 0, 1]);
  expect(answered!.from).toBe(0);
  expect(none!.from).toBe(none!.to);
  expect(few!.to - few!.from).toBeGreaterThan(0.06);
  expect(few!.to).toBeCloseTo(1);
  expect(shares([0, 0, 0]).every(slice => slice.from === 0 || Number.isNaN(slice.from))).toBe(true);
});

it('ends the feedback line on the share of the whole period', () => {
  const day = (up: number | null, down: number | null) => ({up, down}) as Dashboard['daily'][number];
  expect(helpfulShare([day(null, null), day(0, 0), day(1, 1), day(2, 0)])).toEqual([null, null, 50, 75]);
});
