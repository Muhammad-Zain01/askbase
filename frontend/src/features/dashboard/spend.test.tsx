import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {Usage, UsageBucket} from '@/lib/api/usage';
import type {Resource} from '@/lib/use-resource';
import {TooltipProvider} from '@/ui/tooltip';
import {BusiestOperations} from './operations';
import {SpendCard} from './spend';
import {shortAmount} from './usage-days';
import {usageName} from './usage-names';

const empty: UsageBucket = {
  label: 'answer', attempts: 0, local: 0, reported: 0, estimated: 0, free: 0, unpriced: 0, incomplete: 0, withdrawn: 0, uncertain: 0, amounts: [],
};

function usage(total: Partial<UsageBucket>, extra: Partial<Usage> = {}): Usage {
  const row = {...empty, ...total};
  return {
    days: 7, timezone: 'UTC', requested_from: '2026-12-10T00:00:00Z', tracking_since: '2026-12-01T00:00:00Z', computed_at: '2026-12-16T12:00:00Z',
    gap: false, partial: false, total: row, daily: [{...row, label: '2026-12-15'}, {...row, label: '2026-12-16'}], operations: [row], providers: [], models: [], channels: [], ...extra,
  };
}

const card = (resource: Partial<Resource<Usage>>) => renderToStaticMarkup(
  <TooltipProvider><SpendCard usage={{data: undefined, error: undefined, loading: false, stale: false, refreshing: false, reload: vi.fn(), ...resource}} /></TooltipProvider>,
);
const render = (...args: Parameters<typeof usage>) => card({data: usage(...args)});

it('shows a short amount and keeps the exact one in its detail', () => {
  const html = render({attempts: 2, reported: 2, amounts: [{currency: 'USD', reported: '0.072198815', estimated: null}]});
  expect(html).toContain('>0.0722</span>');
  expect(html).toContain('0.072198815 USD · 2 attempts');
  expect(html).toContain('aria-haspopup="dialog"');
  expect(html).not.toContain('est.');
  expect(html).not.toContain('text-warning');
});

it('never adds reported money, estimates or currencies together', () => {
  const html = render({attempts: 3, reported: 1, estimated: 2, amounts: [{currency: 'USD', reported: '1', estimated: '2'}, {currency: 'EUR', reported: null, estimated: '4'}]});
  expect(html).toContain('>1.00</span>');
  expect(html).toContain('USD +2 more');
  expect(html).toContain('1 USD · 2 USD est. · 4 EUR est. · 3 attempts');
  expect(render({attempts: 1, estimated: 1, amounts: [{currency: 'USD', reported: null, estimated: '2'}]})).toContain('>USD est.</span>');
});

it('keeps missing prices, uncertain outcomes and recording gaps visible', () => {
  const amounts = [{currency: 'USD', reported: '1', estimated: null}];
  expect(render({attempts: 5, reported: 1, unpriced: 2, incomplete: 1, withdrawn: 1, uncertain: 1, amounts}, {gap: true})).toContain('>4 missing prices</p>');
  expect(render({attempts: 1, reported: 1, uncertain: 1, amounts}, {gap: true})).toContain('>1 uncertain outcome</p>');
  expect(render({attempts: 1, reported: 1, amounts}, {gap: true})).toContain('>Recording gap</p>');
});

it('counts attempts without prices, and tells free work from work without a price', () => {
  const unpriced = render({attempts: 3, unpriced: 3});
  expect(unpriced).toContain('Spend unavailable');
  expect(unpriced).toContain('>attempts</span>');
  const free = render({attempts: 3, free: 3});
  expect(free).toContain('All free');
  expect(free).not.toContain('Spend unavailable');
});

it('offers no panel without usage, and a retry after a failed load', () => {
  const none = render({});
  expect(none).toContain('No usage recorded in this period');
  expect(none).not.toContain('aria-haspopup');
  expect(card({})).toContain('aria-label="Loading usage"');
  expect(card({error: 'Down'})).toContain('Retry usage');
});

it.each([['0', '0'], ['0.00001', '<0.0001'], ['0.0029', '0.0029'], ['0.61234', '0.61'], ['1234.5', '1,234.50']])('shortens %s to %s', (exact, short) => {
  expect(shortAmount(exact)).toBe(short);
});

it('lists the five busiest operations in words, against the busiest', () => {
  const names = ['answer', 'embed_query', 'vector_search', 'api_get', 'judge', 'extract'];
  const html = renderToStaticMarkup(<BusiestOperations data={usage({attempts: 21}, {operations: names.map((label, i) => ({...empty, label, attempts: i + 1}))})} />);
  expect(html.match(/<li>/g)).toHaveLength(5);
  expect(html.indexOf('Text extraction')).toBeLessThan(html.indexOf('Checking answers'));
  expect(html).toContain('width:100%');
  expect(html).not.toContain('Answering');
  expect(renderToStaticMarkup(<BusiestOperations data={usage({})} />)).toBe('');
  expect([usageName('channels', 'response_api'), usageName('providers', 'new_provider'), usageName('models', 'vendor/some_model')]).toEqual(['API', 'New provider', 'vendor/some_model']);
});
