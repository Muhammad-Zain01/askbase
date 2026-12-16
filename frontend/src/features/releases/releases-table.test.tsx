import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {Release} from '@/lib/api/releases';
import {ReleasesTable} from './releases-table';

const live: Release = {
  number: 2, name: 'December update', createdAt: '2026-12-13', passageCount: 12, live: true,
  settings: {chatModel: 'a/b', embeddingModel: 'c/d', chunkSize: 1000, chunkOverlap: 150, searchMode: 'semantic', topK: 5},
};
const previous = {...live, number: 1, name: null, live: false};

it('shows custom and default names and offers actions only on the non-live release', () => {
  const html = renderToStaticMarkup(<ReleasesTable releases={[live, previous]} onMakeLive={vi.fn()} onDelete={vi.fn()} />);
  expect(html).toContain('December update');
  expect(html).toContain('Actions for Release 1');
  expect(html.match(/Actions for /g)).toHaveLength(1);
});

it('hides release controls for members and for the only live release', () => {
  expect(renderToStaticMarkup(<ReleasesTable releases={[live, previous]} />)).not.toContain('Actions for ');
  expect(renderToStaticMarkup(<ReleasesTable releases={[live]} onMakeLive={vi.fn()} onDelete={vi.fn()} />)).not.toContain('Actions for ');
});
