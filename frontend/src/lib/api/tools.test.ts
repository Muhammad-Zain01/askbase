import {afterEach, expect, it, vi} from 'vitest';
import {connect, disconnect, getTools, testConnection, updateTools} from './tools';

afterEach(() => {
  vi.restoreAllMocks();
});

it('sends a key only on save and enables a tested integration independently', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, {status: 204}));
  const origins = ['https://example.org', 'https://docs.example.org'];
  await connect('org', 'firecrawl', 'secret', {origins, restrict_websites: true});
  await testConnection('org', 'firecrawl', origins[0]!);
  await updateTools('org', {scraper: 'firecrawl'});
  await connect('org', 'firecrawl', '', {origins, restrict_websites: false});
  await disconnect('org', 'firecrawl');
  const base = '/api/v1/orgs/org';
  const path = base + '/settings/integrations/firecrawl';
  expect(request.mock.calls.map(([url, opts]) => [url, opts?.method, opts?.body && JSON.parse(String(opts.body))])).toEqual([
    [path, 'POST', {origins, restrict_websites: true, api_key: 'secret'}],
    [path + '/test', 'POST', {capability: 'scraper', url: origins[0]}],
    [base + '/tools', 'PATCH', {scraper: 'firecrawl'}],
    [path, 'POST', {origins, restrict_websites: false}],
    [path, 'DELETE', undefined],
  ]);
});

it('keeps only public connection fields in the settings state', async () => {
  const row = {id: 'contextdev', max_calls: 4, maxima: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 2, research_sources: 5, firecrawl_credits: 50}, saved_capabilities: [], limits: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 1, research_sources: 5, firecrawl_credits: 50}, name: 'Context.dev', origins: [], restrict_websites: false, connected: true, verified: false, tested_at: null};
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({integrations: [{...row, api_key: 'unexpected'}], scraper: null, search_web: null, search_news: null, map_site: null, crawl_site: null, research_web: null, web_call_limit: 3, workspace_activity: true, visitor_activity: false}),
  );
  expect((await getTools('example')).integrations).toEqual([row]);
});
