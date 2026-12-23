import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {APPS, byCategory} from '@/features/integrations/apps';
import type {Integration} from '@/lib/api/tools';
import {TooltipProvider} from '@/ui/tooltip';
import {Integrations} from './integrations';

const resource = vi.fn();
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/lib/use-resource', () => ({useResource: () => resource()}));

const provider = (id: string, change: Partial<Integration> = {}) => ({id, name: id, connected: false, verified: false, origins: [], ...change}) as Integration;
const render = (integrations: Integration[], more = {}) => {
  resource.mockReturnValue({data: {integrations, connectors: [{id: 'one', name: 'Create Lead', kind: 'api', tools: []}]}, loading: false, reload: vi.fn(), ...more});
  return renderToStaticMarkup(<MemoryRouter><TooltipProvider><Integrations /></TooltipProvider></MemoryRouter>);
};

beforeEach(() => resource.mockReset());

it('lists external apps by category and leaves Custom APIs to Tools', () => {
  const html = render([provider('firecrawl'), provider('contextdev')]);
  expect(html).toContain('<section aria-label="Website crawling"');
  for (const app of APPS) expect(html).toContain(app.description);
  expect(html).not.toContain('Create Lead');
  expect(html).not.toContain('Custom API');
  expect(html).toContain('href="/tools"');
});

it('shows a status only for a connected app', () => {
  const html = render([provider('firecrawl', {connected: true, verified: true}), provider('contextdev')]);
  expect(html).toContain('Manage Firecrawl');
  expect(html).toContain('Connect Context.dev');
  expect(html.match(/Connected/g)).toHaveLength(1);
  expect(html).not.toContain('Not connected');
  expect(render([provider('firecrawl', {connected: true})])).toContain('Needs test');
});

it('serves every logo from the app itself', () => {
  for (const [, src] of render([provider('firecrawl'), provider('contextdev')]).matchAll(/<img src="([^"]+)"/g)) {
    expect(src).not.toMatch(/^https?:|^\/\//);
  }
});

it('keeps the last list on screen when a refresh fails and offers a retry', () => {
  const html = render([provider('firecrawl')], {error: 'The server is unavailable.'});
  expect(html).toContain('The server is unavailable.');
  expect(html).toContain('Try again');
  expect(html).toContain('Firecrawl');
});

it('keeps the order of the catalog when it groups apps', () => {
  const [a, b] = APPS;
  expect(byCategory([a!, {...b!, category: 'CRM'}, {...a!, id: 'third'}]).map(([name, apps]) => [name, apps.length])).toEqual([['Website crawling', 2], ['CRM', 1]]);
});
