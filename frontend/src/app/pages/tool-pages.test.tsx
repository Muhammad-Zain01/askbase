import * as Tooltip from '@radix-ui/react-tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter, Route, Routes} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {monidConnector, twentyConnector} from '@/features/tools/own-app-fixture';
import {ToolNotFound, ToolPage} from '@/features/tools/tool-page';
import type {Connector, Integration, ToolCatalog} from '@/lib/api/tools';
import {ConnectorPage} from './connector-page';
import {KnowledgeRetrievalPage} from './knowledge-retrieval-page';
import {AppPage} from './app-page';

const resource = vi.fn();

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/lib/use-resource', () => ({useResource: () => resource()}));

const connector = (id: string, kind: Connector['kind'], name: string): Connector => ({
  id, kind, name, url: 'https://orders.example.org/x', revision: 'r1', fields: ['status'], headers: kind === 'api' ? ['X-Api-Key'] : [], query: [], body: [],
  tools: [{name: 'lookup', method: kind === 'api' ? 'GET' : null, description: 'Read the order', model_name: name + '_lookup', enabled: false, changed: id === 'changed', parameters: {}}],
});
const firecrawl = {
  id: 'firecrawl', name: 'Firecrawl', connected: true, verified: true, restrict_websites: false, origins: [], tested_at: null,
  max_calls: 4, saved_capabilities: [], tools: ['search_web', 'search_news', 'scraper', 'map_site', 'crawl_site', 'research_web'],
  limits: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 1, research_sources: 5, firecrawl_credits: 50},
  maxima: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 2, research_sources: 5, firecrawl_credits: 50},
} as Integration;
const catalog: ToolCatalog = {
  knowledge_enabled: true, python_tools: [], integrations: [firecrawl], workspace_activity: true, visitor_activity: false,
  connectors: [connector('api1', 'api', 'Orders'), connector('api2', 'api', 'Support'), connector('changed', 'api', 'Drift')],
  scraper: null, search_web: null, search_news: null, map_site: null, crawl_site: null, research_web: null, lookup_company: null, web_call_limit: 3,
};

beforeEach(() => resource.mockReset().mockReturnValue({data: catalog, error: undefined, loading: false, refreshing: false, reload: vi.fn()}));

function render(path: string, state?: unknown) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[{pathname: path.split(/[?#]/)[0], hash: path.includes('#') ? '#' + path.split('#')[1] : '', search: path.split('?')[1] ? '?' + path.split('?')[1] : '', state}]}>
      <Tooltip.Provider>
        <Routes>
          <Route path="/tools/knowledge-retrieval" element={<KnowledgeRetrievalPage />} />
          <Route path="/tools/apps/:app" element={<AppPage />} />
          <Route path="/tools/custom-api/:id" element={<ConnectorPage kind="api" />} />
          <Route path="/tools/*" element={<ToolPage>{() => <ToolNotFound />}</ToolPage>} />
        </Routes>
      </Tooltip.Provider>
    </MemoryRouter>,
  );
}

const regions = (html: string) => [...html.matchAll(/<section aria-label="([^"]+)"/g)].map((match) => match[1]);

it('opens a Custom API at its own address', () => {
  const api = render('/tools/custom-api/api1');
  expect(regions(api)).toEqual(['Operations', 'Test']);
  expect(api.match(/role="tab"/g)).toHaveLength(6);
  expect(api).toContain('Send test request');
  expect(api).toContain('Orders');
  expect(api).toContain('Allowed response fields include status');
  expect(api).not.toContain('Refresh tools');
  expect(api).toContain('>GET<');
});

it('edits every part of a Custom API and never fills a secret in', () => {
  const html = render('/tools/custom-api/api1#details');
  expect(regions(html)).toEqual(['Operations', 'Test', 'Connection']);
  expect(html).toContain('value="https://orders.example.org/x"');
  expect(html).toContain('value="X-Api-Key"');
  expect(html).toContain('Saved. Leave empty to keep it.');
  expect(html).not.toMatch(/type="password"[^>]*value="[^"]/);
  expect(html).toContain('Save changes');
  expect(html).toContain('Connection JSON');
});

it('shows the review step only for an operation whose definition changed', () => {
  const html = render('/tools/custom-api/changed');
  expect(html).toContain('Definition changed');
  expect(html).toContain('Approve and enable lookup');
  expect(render('/tools/custom-api/api2')).not.toContain('Approve and enable');
});

it.each([
  '/tools/custom-api/other-organization-id', '/tools/apps/unknown', '/tools/nothing', '/tools/custom-api/api1/extra',
])('shows not found for %s', (path) => {
  const html = render(path);
  expect(html).toContain('Tool not found');
  expect(regions(html)).toEqual([]);
});

it('shows the connection preview only when the connection was just made', () => {
  expect(render('/tools/custom-api/api1')).not.toContain('Filtered preview');
  const html = render('/tools/custom-api/api1', {preview: {status: 'Open'}});
  expect(regions(html)).toEqual(['Filtered preview', 'Operations', 'Test']);
  expect(html).toContain('&quot;status&quot;: &quot;Open&quot;');
  expect(render('/tools/custom-api/api1', {preview: 'not an object'})).not.toContain('Filtered preview');
});

it('gives an app its tools, limits, test and connection on one page', () => {
  resource.mockReturnValue({data: {...catalog, search_web: 'firecrawl'}, error: undefined, loading: false, refreshing: false, reload: vi.fn()});
  const html = render('/tools/apps/firecrawl');
  expect(html).toContain('1 of 6 tools on');
  expect(html).toContain('Manage connection');
  expect(html).toContain('Web calls per turn');
  expect(html).toContain('Search results');
  expect(html).toContain('Run test');
  expect(html).toContain('Actions for Firecrawl');
  expect(html.match(/role="switch"/g)).toHaveLength(6);
});

it('asks for a connection before an app’s tools can be used', () => {
  resource.mockReturnValue({data: {...catalog, integrations: [{...firecrawl, connected: false, verified: false}]}, error: undefined, loading: false, refreshing: false, reload: vi.fn()});
  const html = render('/tools/apps/firecrawl');
  expect(html).toContain('Connect Firecrawl to use its tools.');
  expect(html).toContain('Turn on one of its tools first.');
  expect(html).not.toContain('Run test');
});

it('explains knowledge retrieval and links to the answer settings', () => {
  const html = render('/tools/knowledge-retrieval');
  expect(regions(html)).toEqual(['Test', 'Draft chat', 'Published answers']);
  expect(html).toContain('/channels#answers');
});

it('says so while loading and when the catalog cannot be read', () => {
  resource.mockReturnValue({data: undefined, error: undefined, loading: true, refreshing: false, reload: vi.fn()});
  expect(render('/tools/apps/firecrawl')).toContain('Loading tool');
  resource.mockReturnValue({data: undefined, error: 'Offline', loading: false, refreshing: false, reload: vi.fn()});
  const html = render('/tools/apps/firecrawl');
  expect(html).toContain('Could not load this tool');
  expect(html).toContain('Try again');
});

it('offers model instructions for knowledge, every web capability and each connector operation', () => {
  expect(render('/tools/knowledge-retrieval')).toContain('Model instructions for Knowledge retrieval');
  const web = render('/tools/apps/firecrawl');
  expect(web.match(/Edit model instructions for /g)).toHaveLength(6);
  expect(web).toContain('Edit model instructions for Page reading');
  for (const path of ['/tools/custom-api/api1', '/tools/custom-api/api2']) {
    expect(render(path)).toContain('Model instructions for lookup');
  }
});

it('gives an app with its own tools their switches, a test for every tool and guidance', () => {
  expect(render('/tools/apps/twenty')).toContain('Connect Twenty to use its tools.');
  resource.mockReturnValue({data: {...catalog, connectors: [twentyConnector]}, error: undefined, loading: false, refreshing: false, reload: vi.fn()});
  const html = render('/tools/apps/twenty');
  expect(html).toContain('Manage connection');
  expect(html.match(/role="switch"/g)).toHaveLength(4);
  expect(html).toContain('2 of 4 tools on');
  expect(html).toContain('Visitors too');
  expect(html.match(/Edit model instructions for /g)).toHaveLength(4);
  expect(html).toContain('Runs one of the Twenty tools');
  // The first tool reads, so there is nothing to warn about yet.
  expect(html).not.toContain('This changes real records');
  // An app is never a Custom API, even by its id.
  expect(render('/tools/custom-api/crm')).toContain('Tool not found');
});

it('gives Monid one switch, no test and no visitor choice', () => {
  expect(render('/tools/apps/monid')).toContain('Connect Monid to use its tools.');
  resource.mockReturnValue({data: {...catalog, connectors: [monidConnector]}, error: undefined, loading: false, refreshing: false, reload: vi.fn()});
  const html = render('/tools/apps/monid');
  expect(html.match(/role="switch"/g)).toHaveLength(1);
  expect(html.match(/role="tab"/g)).toHaveLength(2);
  expect(html.match(/Edit model instructions for /g)).toHaveLength(1);
  expect(html).toContain('1 of 1 tool on');
  expect(html).not.toContain('Only the workspace Draft chat can use this.');
  expect(html).not.toContain('A published version keeps');
});
