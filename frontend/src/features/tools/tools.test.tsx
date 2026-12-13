import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it} from 'vitest';
import type {Integration} from '@/lib/api/tools';
import {ToolChoices} from './add-tool-drawer';
import {ToolsTable} from './tools-table';

const firecrawl: Integration = {
  id: 'firecrawl',
  name: 'Firecrawl',
  connected: true,
  verified: true,
  origins: ['https://docs.example.org'],
  tested_at: '2026-12-13',
};
const context = {...firecrawl, id: 'contextdev', name: 'Context.dev'};

function choices(integrations: Integration[], active?: Integration) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <ToolChoices integrations={integrations} active={active} selected="" choose={() => {}} />
    </MemoryRouter>,
  );
}

it('lists built-in retrieval and only the active web tool, with separate scopes', () => {
  const list = (active?: Integration) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <ToolsTable active={active} onRemove={() => {}} />
      </MemoryRouter>,
    );
  expect(list()).toContain('Knowledge retrieval');
  expect(list()).not.toContain('Web page reader');
  expect(list()).not.toContain('Remove');
  const html = list(firecrawl);
  expect(html).toContain('Web page reader');
  expect(html).toContain('Firecrawl');
  expect(html).toContain('Draft chat, single-page imports');
  expect(html).toContain('Remove');
});

it('directs organizations without a connection to Settings', () => {
  const html = choices([{...firecrawl, connected: false, verified: false}]);
  expect(html).toContain('No connected integrations');
  expect(html).toContain('/settings#integrations');
  expect(html).not.toContain('type="radio"');
});

it('only offers verified alternatives and keeps the current provider marked as added', () => {
  const html = choices([firecrawl, context], firecrawl);
  expect(html).toContain('Added');
  expect(html).toContain('Context.dev');
  expect(html.match(/type="radio"/g)).toHaveLength(1);
  const pending = choices([
    {...firecrawl, verified: false},
    {...context, connected: false, verified: false},
  ]);
  expect(pending).toContain('Needs test');
  expect(pending).not.toContain('Context.dev');
  expect(pending).not.toContain('type="radio"');
});
