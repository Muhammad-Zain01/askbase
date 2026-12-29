import type {ReactNode} from 'react';
import {TooltipProvider} from '@/ui/tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import type {Integration, ToolCatalog} from '@/lib/api/tools';
import {assign, newsUnavailable, toolCount, usualTools} from './web-tools';
import {ToolChoices} from './tool-drawer';
import {ToolGroups} from './tool-groups';
import {monidConnector, twentyConnector} from './own-app-fixture';
import {OwnAppTools} from './own-app-tools';
import {toolMatches} from './tool-match';
import {WebAppTools} from './web-app-tools';

const firecrawl: Integration = {
  id: 'firecrawl',
  tools: ['search_web', 'search_news', 'scraper', 'map_site', 'crawl_site', 'research_web'],
  max_calls: 4, maxima: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 2, research_sources: 5, firecrawl_credits: 50}, saved_capabilities: [],
  limits: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 1, research_sources: 5, firecrawl_credits: 50},
  name: 'Firecrawl',
  connected: true,
  verified: true,
  restrict_websites: true,
  origins: ['https://docs.example.org'],
  tested_at: '2026-12-13',
};
const context: Integration = {...firecrawl, id: 'contextdev', name: 'Context.dev', restrict_websites: false, tools: [...firecrawl.tools, 'lookup_company']};

const catalog: ToolCatalog = {
  knowledge_enabled: true, python_tools: [], connectors: [],
  integrations: [firecrawl, context], workspace_activity: true, visitor_activity: false,
  scraper: null, search_web: null, search_news: null, crawl_site: null, map_site: null, research_web: null, lookup_company: null, web_call_limit: 3,
};

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));

const wrap = (node: ReactNode) => renderToStaticMarkup(<MemoryRouter><TooltipProvider>{node}</TooltipProvider></MemoryRouter>);
const groups = (data: ToolCatalog, busy = false) => wrap(<ToolGroups reload={() => {}} catalog={data} busy={busy} onToggle={() => {}} />);
const tools = (data: ToolCatalog, item: Integration) =>
  wrap(<WebAppTools catalog={data} item={item} busy={false} onAssign={() => {}} onLimits={() => {}} />);
/** The switch with this accessible name. */
const control = (html: string, name: string) => html.match(new RegExp(`<button[^>]*aria-label="${name} in draft chat"[^>]*>`))?.[0] ?? '';
const cards = (html: string) => [...html.matchAll(/<li class="relative[^>]*>.*?<\/li>/gs)].map(([card]) => card);
const titles = (html: string) => [...html.matchAll(/<section aria-label="([^"]+)"/g)].map((match) => match[1]);

it('offers the external apps together, then a Custom API', () => {
  const html = wrap(<ToolChoices catalog={{...catalog, integrations: [firecrawl, {...context, connected: false, verified: false}]}} onSelect={() => {}} />);
  expect(titles(html)).toEqual(['External tools', 'Custom']);
  expect(html.match(/<button/g)).toHaveLength(5);
  expect(html.match(/Connected/g)).toHaveLength(1);
  expect(html).not.toContain('Web search');
});

it('shows only the built-in tool while nothing is connected', () => {
  const off = {connected: false, verified: false};
  const html = groups({...catalog, integrations: [{...firecrawl, ...off}, {...context, ...off}]});
  expect(cards(html)).toHaveLength(1);
  expect(control(html, 'Knowledge retrieval')).toContain('aria-checked="true"');
  expect(html).toContain('href="/tools/knowledge-retrieval"');
});

it('shows each connected app as one card that opens its page', () => {
  const html = groups({...catalog, search_web: firecrawl.id, scraper: firecrawl.id, search_news: context.id});
  expect(cards(html)).toHaveLength(3);
  // Knowledge only. An app's own switches are on its page.
  expect(html.match(/role="switch"/g)).toHaveLength(1);
  expect(html).toContain('href="/tools/apps/firecrawl"');
  expect(html).toContain('href="/tools/apps/contextdev"');
  expect(html).toContain('2 on');
  expect(html).toContain('1 on');
  expect(groups(catalog)).toContain('>Off<');
  // Connected is the normal state, so only trouble gets a badge.
  expect(html).not.toContain('Connected');
  expect(html).not.toContain('General search');
});

it('keeps the switch and the menu above the link that covers a card', () => {
  const api = {...twentyConnector, id: 'lead', kind: 'api' as const, name: 'Create Lead', tools: twentyConnector.tools.slice(0, 1)};
  const html = groups({...catalog, connectors: [api, twentyConnector, monidConnector]});
  expect(cards(html)).toHaveLength(6);
  // The link comes later in the card, so without the raise it takes every click meant for the controls.
  for (const card of cards(html)) {
    expect(card).toContain('isolate');
    expect(card.indexOf('relative z-1')).toBeLessThan(card.indexOf('after:inset-0'));
    expect(card.indexOf('relative z-1')).toBeGreaterThan(0);
  }
  const menus = [...html.matchAll(/aria-label="Actions for ([^"]+)"/g)].map((match) => match[1]);
  expect(menus.sort()).toEqual(['Context.dev', 'Create Lead', 'Firecrawl', 'Monid', 'Twenty']);
});

it('gives every tool of an app its own switch', () => {
  const html = tools({...catalog, search_news: context.id}, context);
  expect(html.match(/role="switch"/g)).toHaveLength(7);
  expect(control(html, 'Context.dev Company lookup')).toContain('aria-checked="false"');
  expect(control(html, 'Context.dev News search')).toContain('aria-checked="true"');
  expect(control(tools(catalog, firecrawl), 'Firecrawl Company lookup')).toBe('');
});

it('says which app a tool would be taken from before it is switched on', () => {
  const data = {...catalog, search_web: context.id};
  expect(tools(data, firecrawl)).toContain('Turning it on takes it from Context.dev');
  expect(tools(data, context)).not.toContain('takes it from');
});

it('keeps the tools of an untested app off', () => {
  const html = tools(catalog, {...firecrawl, verified: false});
  expect(html.match(/role="switch"/g)).toHaveLength(6);
  expect(html.match(/disabled=""/g)).toHaveLength(6);
  expect(groups({...catalog, integrations: [{...firecrawl, verified: false}]})).toContain('Needs test');
});

it('locks every switch while a change is being saved', () => {
  const html = groups({...catalog, search_web: firecrawl.id}, true);
  expect(html.match(/<button[^>]*role="switch"[^>]*>/g)?.every((button) => button.includes('disabled=""'))).toBe(true);
});

it('applies the news restriction to the app that has it', () => {
  const origins = ['one', 'two', 'three', 'four'].map((name) => 'https://' + name + '.org');
  const restricted = {...context, origins, restrict_websites: true};
  const message = 'Works with up to three allowed websites';
  expect(tools(catalog, restricted)).toContain(message);
  expect(control(tools(catalog, restricted), 'Context.dev News search')).toContain('disabled');
  expect(tools(catalog, firecrawl)).not.toContain(message);
  expect(newsUnavailable({...context, origins})).toBe(false);
});

it('turns on the tools an app served last without taking one from another app', () => {
  expect(usualTools(catalog, firecrawl)).toEqual(['search_web', 'search_news', 'scraper']);
  expect(usualTools(catalog, {...firecrawl, saved_capabilities: ['map_site', 'crawl_site']})).toEqual(['map_site', 'crawl_site']);
  expect(usualTools({...catalog, scraper: context.id}, firecrawl)).toEqual(['search_web', 'search_news']);
});

it('changes only the named tools', () => {
  expect(assign(['search_web'], context.id)).toEqual({search_web: context.id});
  expect(assign(['search_web', 'scraper'], null)).toEqual({search_web: null, scraper: null});
});

it('shows limits for the tools that are on, and the credit cap for Firecrawl only', () => {
  const on = (id: string) => ({...catalog, research_web: id, crawl_site: id});
  const html = tools(on(firecrawl.id), firecrawl);
  expect(html).toContain('Firecrawl credits');
  for (const text of ['aria-label="Crawl pages"', 'aria-label="Link depth"']) expect(html).toContain(text);
  expect(html).not.toContain('Mapped links');
  expect(tools(on(context.id), context)).not.toContain('Firecrawl credits');
});

it('shows independent draft switches for built-in, Python and remote tools with identical names', () => {
  const connector = {
    id: 'one', kind: 'api' as const, name: 'Support', url: 'https://support.example.org/x', revision: 'r1', fields: [], headers: [], query: [], body: [],
    tools: [{name: 'lookup', method: null, description: 'Read status', model_name: 'support_lookup', enabled: false, changed: true, parameters: {}}],
  };
  const data = {...catalog, knowledge_enabled: false, search_web: firecrawl.id,
    python_tools: [{label: 'Day count', name: 'test.days', description: 'Count days', enabled: true}],
    connectors: [connector, {...connector, id: 'two', name: 'Sales', tools: [{...connector.tools[0]!, model_name: 'sales_lookup', enabled: true, changed: false}]}],
  };
  const html = groups({...data, integrations: [firecrawl]});
  expect(cards(html)).toHaveLength(5);
  // Knowledge, one Python tool and two Custom APIs.
  expect(html.match(/role="switch"/g)).toHaveLength(4);
  expect(html.match(/aria-checked="true"/g)).toHaveLength(2);
  expect(control(html, 'Support lookup')).toContain('disabled');
  expect(control(html, 'Sales lookup')).toContain('aria-checked="true"');
  expect(control(html, 'Day count')).toContain('aria-checked="true"');
  expect(html).toContain('Model instructions for Day count');
  expect(html).toContain('Definition changed');
});

it('shows an app with its own tools as one card', () => {
  const html = groups({...catalog, search_web: firecrawl.id, connectors: [twentyConnector]});
  expect(cards(html)).toHaveLength(4);
  expect(html).toContain('href="/tools/apps/twenty"');
  expect(cards(html)[3]).toContain('2 on');
  expect(html).not.toContain('New tools');
  expect(html).not.toContain('Definition changed');
  const later = {...twentyConnector, new_tools: 2, tools: twentyConnector.tools.map((tool) => ({...tool, changed: true}))};
  expect(groups({...catalog, connectors: [later]})).toMatch(/Definition changed.*New tools/);
});

it('finds a tool by any words of its name or description', () => {
  expect(toolMatches('', 'General search')).toBe(true);
  expect(toolMatches('  SEARCH general ', 'General search')).toBe(true);
  expect(toolMatches('general news', 'General search', 'Find public sources')).toBe(false);
});

it('searches the tools of an app', () => {
  const own = (query: string) => wrap(<OwnAppTools item={twentyConnector} query={query} busy={false} onToggle={() => {}} />);
  expect(titles(own('task'))).toEqual(['Twenty Tasks']);
  expect(own('task').match(/role="switch"/g)).toHaveLength(2);
  expect(own('invoice')).toContain('No matching tools');
});

it('groups the tools of an app and marks the ones visitors get', () => {
  expect(titles(tools(catalog, context))).toEqual(['Search', 'Websites']);
  const own = wrap(<OwnAppTools item={twentyConnector} busy={false} onToggle={() => {}} />);
  expect(titles(own)).toEqual(['Twenty People', 'Twenty Tasks']);
  expect(own.match(/Visitors too/g)).toHaveLength(1);
  // The names say enough where there are several.
  expect(own).not.toContain('in the CRM');
});

it('searches the Tools page, and finds an app by a tool on its page', () => {
  const found = (query: string) => wrap(<ToolGroups reload={() => {}} catalog={{...catalog, connectors: [twentyConnector]}} query={query} busy={false} onToggle={() => {}} />);
  expect(found('documents').match(/<a /g)).toHaveLength(1);
  expect(found('lookup').match(/<a /g)).toHaveLength(1);
  expect(found('lookup')).toContain('/tools/apps/contextdev');
  expect(found('create a person')).toContain('/tools/apps/twenty');
  expect(cards(found('invoice'))).toEqual([]);
  expect(found('invoice')).toContain('No matching tools');
});

it('counts what the Tools page shows', () => {
  expect(toolCount(catalog)).toBe(3);
  expect(toolCount({...catalog, connectors: [twentyConnector, {...twentyConnector, id: 'one', kind: 'api'}]})).toBe(8);
});
