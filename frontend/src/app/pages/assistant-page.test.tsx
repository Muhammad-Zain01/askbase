import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import type {Assistant} from '@/lib/api';
import {AssistantPage} from './assistant-page';

const assistant: Assistant = {
  instructions: '',
  chatModel: null,
  effectiveChatModel: 'openai/gpt-6-luna',
  topK: 5,
  published: false,
  showSources: true,
  allowedOrigins: [],
  historyRetentionDays: 90,
  liveRelease: null,
  updatedAt: '2026-12-13T12:00:00Z',
};
let data: Assistant;
vi.mock('@/features/assistant/use-assistant', () => ({useAssistant: () => ({data})}));
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/features/assistant/embed', () => ({
  hostedUrl: () => 'https://example.org/a/demo',
  widgetSnippet: () => 'example-widget-code',
}));

function render(hash: string, changes: Partial<Assistant> = {}) {
  data = {...assistant, ...changes};
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/assistant' + hash]}>
      <AssistantPage />
    </MemoryRouter>,
  );
}

it.each([
  ['', 'answers'],
  ['#unknown', 'answers'],
  ['#visitors', 'visitors'],
  ['#sharing', 'sharing'],
  ['#widget', 'widget'],
  ['#api-keys', 'api-keys'],
])('opens the requested assistant section for /assistant%s', (hash, section) => {
  const html = render(hash);
  expect(html.match(/role="tab"/g)).toHaveLength(5);
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html).toContain(`role="tabpanel" aria-labelledby="assistant-tab-${section}"`);
  expect(html.includes('New key')).toBe(section === 'api-keys');
  expect(html.includes('Go to Releases')).toBe(section === 'sharing');
});

it('explains the release prerequisite and exposes sharing actions only when available', () => {
  const empty = render('#sharing');
  expect(empty).toContain('Publish a release before turning on public access.');
  expect(empty).not.toContain('Turn on</button>');
  const off = render('#sharing', {liveRelease: 2});
  expect(off).toContain('Turn on</button>');
  expect(off).not.toContain('Copy hosted link');
  const live = render('#sharing', {liveRelease: 2, published: true});
  expect(live).toContain('Live · Release 2');
  expect(live).toContain('Copy hosted link');
  expect(live).toContain('/assistant#widget');
  expect(live).toContain('Turn off</button>');
});

it('directs widget owners to Sharing until the assistant is live', () => {
  expect(render('#widget')).toContain('to get the embed code');
  expect(render('#widget', {liveRelease: 2, published: true})).toContain('example-widget-code');
});
