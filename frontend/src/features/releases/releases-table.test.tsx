import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {Release} from '@/lib/api/releases';
import {ReleasesTable} from './releases-table';

const newest: Release = {
  number: 2, name: 'December update', createdAt: '2026-12-13', passageCount: 12, inUse: true,
  settings: {chatModel: 'a/b', embeddingModel: 'c/d', chunkSize: 1000, chunkOverlap: 150, topK: 5},
};
const previous = {...newest, number: 1, name: null, inUse: false};

it('shows custom and default names, marks the newest and offers a menu on every release', () => {
  const html = renderToStaticMarkup(<ReleasesTable releases={[newest, previous]} onDelete={vi.fn()} />);
  expect(html).toContain('December update');
  expect(html.match(/Latest/g)).toHaveLength(1);
  expect(html).toContain('Actions for Release 1');
  expect(html).toContain('Actions for December update (#2)');
});

it('hides release controls for members and for the only release', () => {
  expect(renderToStaticMarkup(<ReleasesTable releases={[newest, previous]} />)).not.toContain('Actions for ');
  expect(renderToStaticMarkup(<ReleasesTable releases={[newest]} onDelete={vi.fn()} />)).not.toContain('Actions for ');
});
