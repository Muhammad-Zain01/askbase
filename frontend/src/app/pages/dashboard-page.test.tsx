import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {TooltipProvider} from '@/ui/tooltip';
import {DashboardPage} from './dashboard-page';

const state = vi.hoisted(() => ({admin: true, data: {} as object}));
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo', useIsAdmin: () => state.admin}));
vi.mock('@/features/dashboard/use-dashboard', () => ({useDashboard: () => ({data: state.data, loading: false, reload: vi.fn()})}));

const summary = {
  days: 7, timezone: 'UTC', requested_from: '2026-12-10T00:00:00Z', effective_from: '2026-12-10T00:00:00Z', computed_at: '2026-12-16T12:00:00Z',
  active_conversations: 3, completed: 6, unanswered: 1, up: 3, down: 1, published: true,
  serving: [{id: 'w1', name: 'Docs chat', kind: 'web', version: 2, pinned: false}],
  daily: Array.from({length: 7}, (_, i) => ({
    day: '2026-12-' + (10 + i), coverage: i === 6 ? 'partial' : 'full',
    answered: i === 6 ? 3 : 0, conversation: i === 6 ? 2 : 0, no_answer: Number(i === 6),
  })),
};

beforeEach(() => { state.admin = true; state.data = summary; });

const render = () => renderToStaticMarkup(<MemoryRouter><TooltipProvider><DashboardPage /></TooltipProvider></MemoryRouter>);

/** The text of one stat card, so a number is checked beside its own label. */
function stat(html: string, label: string) {
  const start = html.indexOf(`role="group" aria-label="${label}"`);
  expect(start).toBeGreaterThan(-1);
  const next = html.indexOf('role="group"', start + 1);
  return html.slice(start, next);
}

it('links the counts that need a look to the messages behind them', () => {
  const html = render();
  const unanswered = stat(html, 'Unanswered questions');
  expect(unanswered).toContain('of 4 questions');
  expect(unanswered).toContain('href="/visitors?view=messages&amp;show=unanswered"');
  const feedback = stat(html, 'Feedback');
  expect(feedback).toContain('75%');
  expect(feedback).toContain('3 up · 1 down');
  expect(feedback).toContain('href="/visitors?view=messages&amp;show=down"');
  expect(stat(html, 'Channels on')).toContain('Docs chat');
  expect(html).toContain('Recent conversations');
  expect(html).not.toContain('Showing history since');
});

it('asks for no review when nothing needs one, and never shows a missing rating as zero', () => {
  state.data = {...summary, unanswered: 0, up: 0, down: 0, serving: [], effective_from: '2026-12-14T09:30:00Z'};
  const html = render();
  expect(html).not.toContain('/visitors?view=messages');
  expect(stat(html, 'Feedback')).toContain('Unrated');
  expect(stat(html, 'Feedback')).not.toContain('0%');
  expect(stat(html, 'Channels on')).toContain('Turn on a channel');
  expect(html).toContain('Showing history since Dec 14, 9:30 AM UTC');
});

it('keeps usage and channel settings from members', () => {
  expect(render()).toContain('Loading usage');
  state.admin = false;
  const html = render();
  expect(html).not.toContain('Loading usage');
  expect(html).not.toContain('href="/channels');
  expect(html).toContain('Docs chat');
});
