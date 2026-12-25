import {Fragment} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {WebsitePagePreview} from '@/features/sources/website-page-preview';
import {useResource} from '@/lib/use-resource';
import {TooltipProvider} from '@/ui/tooltip';
import {WebsiteSourcePage} from './website-source-page';

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/features/documents/documents-context', () => ({useDocuments: () => ({})}));
vi.mock('@/features/jobs/jobs-context', () => ({useJobs: () => ({})}));
vi.mock('@/lib/use-resource', () => ({useResource: vi.fn()}));
// Render the drawer inline for server-side assertions.
vi.mock('@radix-ui/react-dialog', async (load) => ({...await load<typeof import('@radix-ui/react-dialog')>(), Portal: Fragment}));

const page = {
  id: 'intro', title: 'Introduction', url: 'https://example.org/intro', resolved_url: 'https://example.org/start',
  status: 'ready' as const, chunks: 3, error: null,
};
const resource = {loading: false, stale: false, refreshing: false, error: undefined, reload: vi.fn()};

it('shows the pages list without loading or selecting the first page', () => {
  const load = vi.mocked(useResource).mockClear();
  load.mockReturnValue({...resource, data: {
    url: page.url, mode: 'selected', status: 'ready', created_at: '2026-01-01', indexed_count: 1, page_count: 1, finished_count: 1,
    pages: [page, {...page, id: 'other', title: 'Excluded page', status: 'excluded'}],
  }});
  const html = renderToStaticMarkup(<MemoryRouter><TooltipProvider><WebsiteSourcePage /></TooltipProvider></MemoryRouter>);
  expect(load).toHaveBeenCalledTimes(1);
  expect(html).toContain('aria-haspopup="dialog"');
  expect(html).toContain('Introduction');
  expect(html).toContain('Pages indexed');
  expect(html).toContain('example.org/start<');
  expect(html).not.toContain('Excluded page');
  expect(html).not.toContain('data-selected="true"');
  expect(html).toContain('Open original page https://example.org/start');
  expect(html).toContain('Delete page https://example.org/start');
});

it('offers a full-page view separately from the original link while waiting for saved content', () => {
  vi.mocked(useResource).mockReturnValue({...resource, data: {markdown: null}});
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <WebsitePagePreview sourceId="site" page={page} trigger={{focus: vi.fn()}} onClose={vi.fn()} />
    </TooltipProvider>,
  );
  expect(html).toContain('role="dialog"');
  expect(html).toContain('Full page');
  expect(html).toContain('href="https://example.org/start"');
  expect(html).toContain('There is no saved content for this page yet.');
});
