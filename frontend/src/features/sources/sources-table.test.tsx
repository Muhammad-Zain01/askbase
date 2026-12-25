import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {DocumentRecord} from '@/lib/api';
import {TooltipProvider} from '@/ui/tooltip';
import type {SourceRow} from './source-list';
import {SourcesTable} from './sources-table';

const document = {id: 'd', filename: 'Refunds.pdf', sizeBytes: 2048, status: 'ready', chunkCount: 1, lastError: null, createdAt: '2026-01-01T00:00:00Z'} as DocumentRecord;
const rows: SourceRow[] = [
  {kind: 'document', value: document},
  {kind: 'website', value: {id: 'w', url: 'https://example.org/help/', mode: 'crawl', page_limit: 100, status: 'partial', truncated: false, error: 'Two pages refused.', created_at: '2026-01-01T00:00:00Z', page_count: 8, indexed_count: 6, finished_count: 8}},
];
const html = renderToStaticMarkup(<TooltipProvider><SourcesTable rows={rows} onOpen={vi.fn()} onDelete={vi.fn()} /></TooltipProvider>);

it('names each source, with its type below and what is indexed beside it', () => {
  for (const text of ['Refunds.pdf', 'PDF · 2 KB', '1 passage', 'example.org/help', 'Whole website', '6 of 8 pages', 'Some pages failed']) expect(html).toContain(`>${text}<`);
});

it('keeps the full address for the tooltip and the row menu', () => {
  expect(html).toContain('title="https://example.org/help/"');
  expect(html).toContain('aria-label="Actions for https://example.org/help/"');
});
