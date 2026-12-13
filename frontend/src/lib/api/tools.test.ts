import {afterEach, expect, it, vi} from 'vitest';
import {connect, disconnect, getTools, testConnection, updateTools} from './tools';

afterEach(() => {
  vi.restoreAllMocks();
});

it('sends a key only on save and enables a tested integration independently', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, {status: 204}));
  const origins = ['https://example.org'];
  await connect('org', 'firecrawl', 'secret', origins);
  await testConnection('org', 'firecrawl', origins[0]!);
  await updateTools('org', {scraper: 'firecrawl'});
  await connect('org', 'firecrawl', '', origins);
  await disconnect('org', 'firecrawl');
  const base = '/api/v1/orgs/org';
  const path = base + '/settings/integrations/firecrawl';
  expect(request.mock.calls.map(([url, opts]) => [url, opts?.method, opts?.body && JSON.parse(String(opts.body))])).toEqual([
    [path, 'POST', {origins, api_key: 'secret'}],
    [path + '/test', 'POST', {url: origins[0]}],
    [base + '/tools', 'PATCH', {scraper: 'firecrawl'}],
    [path, 'POST', {origins}],
    [path, 'DELETE', undefined],
  ]);
});

it('keeps only public connection fields in the settings state', async () => {
  const row = {id: 'contextdev', name: 'Context.dev', origins: [], connected: true, verified: false, tested_at: null};
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({integrations: [{...row, api_key: 'unexpected'}], scraper: null, workspace_activity: true, visitor_activity: false}),
  );
  expect((await getTools('example')).integrations).toEqual([row]);
});
