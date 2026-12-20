import {TooltipProvider} from '@/ui/tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it} from 'vitest';
import type {Integration, ToolCatalog} from '@/lib/api/tools';
import {newsUnavailable, providerDraft, webAssignments} from './web-tools';
import {ToolChoices} from './tool-drawer';
import {WebSettings} from './web-search-sections';
import {ToolsTable} from './tools-table';

const firecrawl: Integration = {
  id: 'firecrawl',
  max_calls: 4, maxima: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 2, research_sources: 5, firecrawl_credits: 50}, saved_capabilities: [],
  limits: {search_results: 5, news_results: 5, map_links: 10, crawl_pages: 3, crawl_depth: 1, research_sources: 5, firecrawl_credits: 50},
  name: 'Firecrawl',
  connected: true,
  verified: true,
  restrict_websites: true,
  origins: ['https://docs.example.org'],
  tested_at: '2026-12-13',
};
const context = {...firecrawl, id: 'contextdev', name: 'Context.dev', restrict_websites: false};

const catalog: ToolCatalog = {
  knowledge_enabled: true, web_enabled: true, python_tools: [], connectors: [],
  integrations: [firecrawl, context], workspace_activity: true, visitor_activity: false,
  scraper: null, search_web: null, search_news: null, crawl_site: null, map_site: null, research_web: null, web_call_limit: 3,
};

function settings(providers: Integration[]) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <TooltipProvider><WebSettings providers={providers} provider={providers[0]} enabled={['scraper']} busy={false}
        edit={() => {}} limits={providers[0]?.limits} setLimits={() => {}} toggle={() => {}} select={() => {}} limit={3} setLimit={() => {}} /></TooltipProvider>
    </MemoryRouter>,
  );
}

it('offers a single Web search tool before configuration', () => {
  const html = renderToStaticMarkup(<ToolChoices added={false} onSelect={() => {}} />);
  expect(html).toContain('Web search');
  expect(html).toContain('Custom API');
  expect(html).toContain('MCP server');
  expect(html.match(/<button/g)).toHaveLength(3);
  expect(html).not.toContain('combobox');
  expect(html).not.toContain('role="switch"');
});

it('groups active capabilities in one row and makes reader-only access explicit', () => {
  const list = (data: ToolCatalog) => renderToStaticMarkup(
    <MemoryRouter>
      <ToolsTable reload={() => {}} catalog={data} busy={false} onToggle={() => {}} onRemove={() => {}} />
    </MemoryRouter>,
  );
  expect(list(catalog)).toContain('Knowledge retrieval');
  expect(list(catalog)).not.toContain('Remove');
  expect(list({...catalog, scraper: context.id})).toContain('General and news search are off');
  const html = list({...catalog, scraper: firecrawl.id, search_news: context.id});
  expect(html).toContain('News search · Page reading');
  expect(html).toContain('Firecrawl, Context.dev');
  expect(html).toContain('Draft chat, single-page imports');
  expect(html.match(/Actions for Web search/g)).toHaveLength(1);
  expect(html).not.toContain('Remove web search');
  expect(html).not.toContain('Website crawling');
});

it('shows providers that still need a key or a test', () => {
  const html = settings([{...firecrawl, connected: false, verified: false}]);
  expect(html).toContain('Not connected');
  expect(html).toContain('/settings#integrations');
  expect(settings([{...firecrawl, verified: false}])).toContain('Needs test');
});

it('keeps each provider’s last selection separate from the active capabilities', () => {
  const saved: Integration = {...firecrawl, saved_capabilities: ['map_site', 'crawl_site']};
  const active = {...catalog, scraper: context.id};
  expect(providerDraft(active, saved).switches).toEqual(['map_site', 'crawl_site']);
  expect(providerDraft(active, context).switches).toEqual(['scraper']);
  expect(providerDraft(catalog, firecrawl).switches).toEqual(['search_web', 'search_news', 'scraper']);
});

it('uses one integration picker, a call limit and six switches', () => {
  const html = settings([firecrawl, context]);
  expect(html.match(/role="combobox"/g)).toHaveLength(2);
  expect(html).toContain('About Capabilities');
  expect(html).not.toContain('Set the maximum per request');
  expect(html.match(/role="switch"/g)).toHaveLength(6);
  expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
  expect(html).toContain('https://docs.example.org');
  expect(settings([context])).toContain('Any public HTTPS website');
});

it('applies the news restriction to the selected provider only', () => {
  const origins = ['one', 'two', 'three', 'four'].map((name) => 'https://' + name + '.org');
  const restricted = {...context, origins, restrict_websites: true};
  const message = 'Context.dev news supports up to three allowed websites';
  expect(settings([restricted, firecrawl])).toContain(message);
  expect(settings([firecrawl, restricted])).not.toContain(message);
  expect(newsUnavailable({...context, origins})).toBe(false);
});

it('clears disabled actions on provider change and removal', () => {
  expect(webAssignments(context.id, ['search_web', 'search_news'])).toEqual({
    search_web: context.id, search_news: context.id, scraper: null, map_site: null, crawl_site: null, research_web: null,
  });
  expect(Object.values(webAssignments('', []))).toEqual(Array(6).fill(null));
});

it('only shows the credit cap for Firecrawl and shows limits for selected actions', () => {
  function render(provider: Integration) {
    return renderToStaticMarkup(
      <MemoryRouter>
        <TooltipProvider><WebSettings providers={[firecrawl, context]} provider={provider} enabled={['research_web', 'crawl_site']}
          limits={provider.limits} edit={() => {}} setLimits={() => {}} busy={false}
          toggle={() => {}} select={() => {}} limit={3} setLimit={() => {}} /></TooltipProvider>
      </MemoryRouter>,
    );
  }
  const html = render(firecrawl);
  expect(html).toContain('Firecrawl credits');
  expect(html).toContain('Crawl pages');
  expect(html).toContain('Link depth');
  expect(html).not.toContain('Mapped links');
  expect(render(context)).not.toContain('Firecrawl credits');
});

it('shows independent draft switches for built-in, Python and remote tools with identical names', () => {
  const connector = {
    id: 'one', kind: 'mcp' as const, name: 'Support', url: 'https://support.example.org/mcp', revision: 'r1', fields: [], headers: [],
    tools: [{name: 'lookup', method: null, description: 'Read status', model_name: 'support_lookup', enabled: false, changed: true, parameters: {}}],
  };
  const data = {...catalog, knowledge_enabled: false, web_enabled: false, search_web: firecrawl.id,
    python_tools: [{label: 'Day count', name: 'test.days', description: 'Count days', enabled: true}],
    connectors: [connector, {...connector, id: 'two', name: 'Sales', tools: [{...connector.tools[0]!, model_name: 'sales_lookup', enabled: true, changed: false}]}],
  };
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <ToolsTable reload={() => {}} catalog={data} busy={false} onToggle={() => {}} onRemove={() => {}} />
    </MemoryRouter>,
  );
  expect(html.match(/role="switch"/g)).toHaveLength(5);
  expect(html.match(/aria-checked="true"/g)).toHaveLength(2);
  expect(html).toContain('Support lookup in draft chat');
  expect(html).toContain('Sales lookup in draft chat');
  expect(html).toContain('Day count in draft chat');
  expect(html).toContain('Model instructions for Day count');
  expect(html).toContain('Versions only');
  expect(html).toContain('Definition changed');
  expect(html).toContain('Verified');
  expect(html).toContain('Off');
  expect(html).toContain('On');
});
