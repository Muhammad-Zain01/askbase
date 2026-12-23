import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {Usage, UsageBucket} from '@/lib/api/usage';
import {TooltipProvider} from '@/ui/tooltip';
import {UsageCard} from './usage-card';

const state = vi.hoisted(() => ({data: undefined as unknown}));
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/lib/use-resource', () => ({useResource: () => ({data: state.data, reload: vi.fn()})}));

const empty: UsageBucket = {
  label: 'answer', attempts: 0, local: 0, reported: 0, estimated: 0, free: 0, unpriced: 0, incomplete: 0, withdrawn: 0, uncertain: 0, amounts: [],
};

function render(total: Partial<UsageBucket>, extra: Partial<Usage> = {}) {
  const row = {...empty, ...total};
  state.data = {
    days: 7, timezone: 'UTC', requested_from: '2026-12-10T00:00:00Z', tracking_since: '2026-12-01T00:00:00Z', computed_at: '2026-12-16T12:00:00Z',
    gap: false, partial: false, total: row, daily: [{...row, label: '2026-12-16'}], operations: [row], providers: [], models: [], channels: [], ...extra,
  } satisfies Usage;
  return renderToStaticMarkup(<TooltipProvider><UsageCard days={7} /></TooltipProvider>);
}

it('shows only the kinds of spend the period used, with exact amounts', () => {
  const reported = render({attempts: 2, reported: 2, amounts: [{currency: 'USD', reported: '0.072198815', estimated: null}]});
  expect(reported).toContain('0.072198815 USD');
  expect(reported).toContain('Reported spend');
  expect(reported).not.toContain('Estimated');
  expect(reported).not.toContain('missing price');
  const both = render({attempts: 2, reported: 1, estimated: 1, amounts: [{currency: 'USD', reported: '1', estimated: '2'}]});
  expect(both).toContain('Reported spend');
  expect(both).toContain('Estimated spend');
});

it('keeps missing prices, uncertain outcomes and recording gaps visible', () => {
  const html = render({attempts: 5, reported: 1, unpriced: 2, incomplete: 1, withdrawn: 1, uncertain: 1,
    amounts: [{currency: 'USD', reported: '1', estimated: null}]}, {gap: true, partial: true});
  expect(html).toContain('>4 missing prices</span>');
  expect(html).toContain('4 missing prices · 1 uncertain outcome');
  expect(html).toContain('Recording was interrupted');
  expect(render({attempts: 1, free: 1, uncertain: 1})).toContain('1 uncertain outcome');
});

it('tells free work from work without a price', () => {
  expect(render({attempts: 3, free: 3})).not.toContain('Spend unavailable');
  expect(render({attempts: 3, free: 3})).toContain('3 free');
  expect(render({attempts: 3, unpriced: 3})).toContain('Spend unavailable');
});
