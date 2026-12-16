import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it} from 'vitest';
import type {DocumentTool} from '@/lib/api/document-tools';
import type {Integration, ToolCatalog} from '@/lib/api/tools';
import {newsUnavailable, providerDraft, webAssignments} from './web-tools';
import {ToolChoices, WebSettings} from './add-tool-drawer';
import {NothingShared, SetupSteps} from './document-tool-drawer';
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
  integrations: [firecrawl, context], workspace_activity: true, visitor_activity: false,
  scraper: null, search_web: null, search_news: null, crawl_site: null, map_site: null, research_web: null, web_call_limit: 3,
};

function settings(providers: Integration[]) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <WebSettings providers={providers} provider={providers[0]} enabled={['scraper']} busy={false}
        edit={() => {}} limits={providers[0]?.limits} setLimits={() => {}} toggle={() => {}} select={() => {}} limit={3} setLimit={() => {}} />
    </MemoryRouter>,
  );
}

it('offers a single Web search tool before configuration', () => {
  const html = renderToStaticMarkup(<ToolChoices added={false} onSelect={() => {}} />);
  expect(html).toContain('Web search');
  expect(html).toContain('Set up');
  expect(html).not.toContain('combobox');
  expect(html).not.toContain('role="switch"');
});

const notion: DocumentTool = {id: 'notion', name: 'Notion', connected: true, enabled: true, account: 'Acme workspace'};
const drive: DocumentTool = {id: 'google_drive', name: 'Google Drive', connected: true, enabled: false, account: 'bot@acme.example'};

it('offers Notion and Google Drive beside Web search', () => {
  const html = renderToStaticMarkup(<ToolChoices added={false} onSelect={() => {}} documents={[notion, drive]} />);
  expect(html.match(/<button/g)).toHaveLength(3);
  expect(html.match(/Added/g)).toHaveLength(1);
  expect(html).toContain('Google Drive');
});

it('lists only document tools that are turned on', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <ToolsTable catalog={catalog} documents={[notion, drive]} onRemove={() => {}} onConfigure={() => {}} />
    </MemoryRouter>,
  );
  expect(html).toContain('Acme workspace');
  expect(html).toContain('Remove Notion');
  expect(html).not.toContain('Google Drive');
});

it('explains where to get each key and what to share', () => {
  expect(renderToStaticMarkup(<SetupSteps id="notion" />)).toContain('API token');
  expect(renderToStaticMarkup(<SetupSteps id="google_drive" />)).toContain('service account');
  expect(renderToStaticMarkup(<NothingShared tool={drive} account="bot@acme.example" />)).toContain('bot@acme.example');
});

it('groups active capabilities in one row and makes reader-only access explicit', () => {
  const list = (data: ToolCatalog) => renderToStaticMarkup(
    <MemoryRouter>
      <ToolsTable catalog={data} onRemove={() => {}} onConfigure={() => {}} />
    </MemoryRouter>,
  );
  expect(list(catalog)).toContain('Knowledge retrieval');
  expect(list(catalog)).not.toContain('Remove');
  expect(list({...catalog, scraper: context.id})).toContain('General and news search are off');
  const html = list({...catalog, scraper: firecrawl.id, search_news: context.id});
  expect(html).toContain('News search · Page reading');
  expect(html).toContain('Firecrawl, Context.dev');
  expect(html).toContain('Draft chat, single-page imports');
  expect(html.match(/Configure web search/g)).toHaveLength(1);
  expect(html).toContain('Remove web search');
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
        <WebSettings providers={[firecrawl, context]} provider={provider} enabled={['research_web', 'crawl_site']}
          limits={provider.limits} edit={() => {}} setLimits={() => {}} busy={false}
          toggle={() => {}} select={() => {}} limit={3} setLimit={() => {}} />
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
