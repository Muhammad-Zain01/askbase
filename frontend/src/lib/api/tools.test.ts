import {afterEach, expect, it, vi} from 'vitest';
import {addConnector, approveChangedTool, connect, disconnect, getTools, removeConnector, saveInstructions, switchTool, testConnection, testConnector, updateTools} from './tools';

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
  const row = {id: 'contextdev', tools: ['search_web', 'lookup_company'], max_calls: 4, maxima: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 2, research_sources: 5, firecrawl_credits: 50}, saved_capabilities: [], limits: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 1, research_sources: 5, firecrawl_credits: 50}, name: 'Context.dev', origins: [], restrict_websites: false, connected: true, verified: false, tested_at: null};
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({knowledge_enabled: true, python_tools: [], connectors: [], integrations: [{...row, api_key: 'unexpected'}], scraper: null, search_web: null, search_news: null, map_site: null, crawl_site: null, research_web: null, lookup_company: null, web_call_limit: 3, workspace_activity: true, visitor_activity: false}),
  );
  expect((await getTools('example')).integrations).toEqual([row]);
});

it('scopes activation, review and removal and discards secrets in responses', async () => {
  const item = {
    name: 'Support', id: 'abc', revision: 'rev', kind: 'api', url: 'https://example.org/x', fields: [], headers: [], query: [], body: [],
    tools: [{name: 'lookup', method: 'GET', model_name: 'api_lookup', description: 'Get status', parameters: {}, enabled: false, changed: false}],
  };
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, {status: 204}));
  fetch.mockResolvedValueOnce(Response.json({connector: {...item, token: 'secret'}, preview: null}, {status: 201}));
  const {connector} = await addConnector('org', {kind: 'api', name: item.name, url: item.url, shared: true, method: 'GET', description: 'Get status', fields: ['status'], parameters: {}, query: [], body: [], sample: {}, headers: {}});
  expect(connector).toEqual(item);
  await switchTool('org', 'lookup', true, connector);
  await approveChangedTool('org', connector, 'lookup');
  await removeConnector('org', item.id);
  await switchTool('org', 'test.days', false);
  const path = '/api/v1/orgs/org/tools';
  expect(fetch.mock.calls.slice(1).map(([url, opts]) => [url, opts?.method, opts?.body && JSON.parse(String(opts.body))])).toEqual([
    [path + '/connectors/abc', 'PATCH', {name: 'lookup', revision: 'rev', enabled: true}],
    [path + '/connectors/abc', 'PATCH', {name: 'lookup', revision: 'rev', enabled: true, reviewed: true}],
    [path + '/connectors/abc', 'DELETE', undefined],
    [path + '/switch', 'PATCH', {name: 'test.days', enabled: false}],
  ]);
});

it('sends a delete only with the record the person was shown', async () => {
  const record = {name: 'Ann Example', email: 'ann@example.com'};
  const reply = {sent: {}, status: 200, reply: null, shared: null, problem: null, confirm: record};
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(reply));
  const args = {record: 'ann@example.com'};
  const {confirm} = await testConnector('org', 'crm', args, 'delete_person');
  expect(confirm).toEqual(record);
  await testConnector('org', 'crm', args, 'delete_person', confirm ?? undefined);
  expect(fetch.mock.calls.map(([, opts]) => JSON.parse(String(opts?.body)))).toEqual([
    {args, name: 'delete_person'}, {args, name: 'delete_person', confirm: record},
  ]);
});

it('requires a confirmed connection test without replaying an ambiguous result', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('<html>private</html>'))
    .mockResolvedValueOnce(new Response(null, {status: 204}));
  await expect(testConnection('org', 'firecrawl', 'https://example.org')).rejects.toThrow(/Check the result/);
  expect(request).toHaveBeenCalledOnce();
  await expect(testConnection('org', 'firecrawl', 'https://example.org/new')).resolves.toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});

it('saves one instruction without changing the definition or access', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, {status: 204}));
  await saveInstructions('org', 'knowledge', 'Find policy details.');
  await saveInstructions('org', 'web.scraper', '');
  await saveInstructions('org', 'lookup', 'Ask for an ID.', {id: 'one', revision: 'r1'});
  const path = '/api/v1/orgs/org/tools';
  expect(fetch.mock.calls.map(([url, opts]) => [url, opts?.method, JSON.parse(String(opts?.body))])).toEqual([
    [path + '/instructions', 'PUT', {name: 'knowledge', text: 'Find policy details.'}],
    [path + '/instructions', 'PUT', {name: 'web.scraper', text: ''}],
    [path + '/connectors/one/instructions', 'PUT', {name: 'lookup', revision: 'r1', text: 'Ask for an ID.'}],
  ]);
});
