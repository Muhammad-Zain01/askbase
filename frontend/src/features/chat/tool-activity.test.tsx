import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {ActivitySchema} from '@/lib/api/agent-stream';
import {ToolActivity} from './tool-activity';

it('shows the provider and progress of each web call without raw results', () => {
  const items = [
    ActivitySchema.parse({toolCallId: 'news', name: 'search_news', status: 'complete', count: 1, elapsed: 30,
      input: {provider: 'Context.dev'}, output: 'private'}),
    ActivitySchema.parse({toolCallId: 'page', name: 'scrape_page', status: 'running', input: {provider: 'Firecrawl'}}),
  ];
  const html = renderToStaticMarkup(<ToolActivity items={items} />);
  expect(html).toContain('Search news · Context.dev · complete');
  expect(html).toContain('1 result');
  expect(html).toContain('30 ms');
  expect(html).toContain('Read web page · Firecrawl · running');
  expect(html).toContain('animate-spin');
  expect(html).not.toContain('private');
});

it('renders the approved label for a new tool without exposing its arguments', () => {
  const item = ActivitySchema.parse({
    toolCallId: 'local', name: 'lookup_ticket', status: 'complete', count: 1,
    input: {label: 'Look up ticket', provider: 'Support', ticket: 'private', query: 'private query'},
  });
  const html = renderToStaticMarkup(<ToolActivity items={[item]} />);
  expect(html).toContain('Look up ticket · Support · complete');
  expect(html).not.toContain('private');
});
