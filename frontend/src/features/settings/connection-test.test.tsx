import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it} from 'vitest';
import type {Integration} from '@/lib/api/tools';
import {ConnectionTest, type TestState} from './connection-test';

const item: Integration = {
  id: 'firecrawl',
  tools: ['search_web', 'search_news', 'scraper', 'map_site', 'crawl_site', 'research_web'],
  max_calls: 4, maxima: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 2, research_sources: 5, firecrawl_credits: 50}, saved_capabilities: [],
  limits: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 1, research_sources: 5, firecrawl_credits: 50},
  name: 'Firecrawl',
  connected: true,
  origins: [],
  restrict_websites: false,
  tested_at: '2026-12-13T10:00:00Z',
  verified: true,
};

function render(state: TestState, edited = false, provider = item) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ConnectionTest capability="scraper" onSelect={() => {}} item={provider} edited={edited} state={state} url="https://example.org" onChange={() => {}} onTest={() => {}} onLeave={() => {}} />
    </MemoryRouter>,
  );
}

it('replaces the previous test with a live loading message and a busy button', () => {
  const html = render({status: 'testing', started: Date.now()});
  expect(html).toContain('aria-busy="true"');
  expect(html).toContain('animate-spin');
  expect(html).toContain('role="status"');
  expect(html).toContain('Testing Firecrawl');
  expect(html).not.toContain('Choose its tools');
  expect(html).not.toContain('<time');
});

it('shows the reason and retry action on failure even when the previous test succeeded', () => {
  const html = render({status: 'failed', message: 'Choose a page on an allowed website.'});
  expect(html).toContain('role="alert"');
  expect(html).toContain('Choose a page on an allowed website.');
  expect(html).toContain('Try again');
  expect(html).not.toContain('Choose its tools');
});

it('shows a successful read and where to manage the tool before the catalog refreshes', () => {
  const html = render({status: 'success'}, false, {...item, id: 'contextdev', name: 'Context.dev', verified: false});
  expect(html).toContain('Connection verified');
  expect(html).toContain('Context.dev read the test page and returned Markdown.');
  expect(html).toContain('href="/tools/apps/contextdev"');
});

it('shows the saved check on reopen and hides stale results for edits', () => {
  expect(render({status: 'previous'})).toContain('<time');
  expect(render({status: 'idle'})).not.toContain('Verified');
  const edited = render({status: 'success'}, true);
  expect(edited).toContain('Save your changes before testing');
  expect(edited).not.toContain('Connection verified');
});
