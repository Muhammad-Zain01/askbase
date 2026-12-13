import {describe, expect, it} from 'vitest';
import type {DocumentRecord} from '@/lib/api';
import type {WebsiteSource} from '@/lib/api/sources';
import {sourceList, sourceName} from './source-list';

const file: DocumentRecord = {
  id: 'file', filename: 'Guide.pdf', status: 'ready', createdAt: '2026-08-01', updatedAt: '2026-08-01',
  contentHash: '', storagePath: '', sizeBytes: 100, chunkCount: 1, lastError: null, attemptCount: 1,
};
const website: WebsiteSource = {
  id: 'site', url: 'https://example.org/guide', mode: 'crawl', status: 'ready', created_at: '2026-08-02',
  page_limit: 10, truncated: false, error: null, page_count: 1, indexed_count: 1, finished_count: 1,
};
const documents = [file, {...file, id: 'page', filename: 'Scraped page', sourceId: website.id}];

describe('source list', () => {
  it('counts a website once and interleaves uploads and websites by date', () => {
    const {matches, counts} = sourceList(documents, [website], 'all', '');
    expect(counts).toEqual({all: 2, document: 1, website: 1});
    expect(matches.map(sourceName)).toEqual([website.url, file.filename]);
  });

  it('combines the type filter with trimmed case-insensitive name and URL searches', () => {
    expect(sourceList(documents, [website], 'document', ' GUIDE ').matches.map(sourceName)).toEqual([file.filename]);
    expect(sourceList(documents, [website], 'website', 'Example').matches.map(sourceName)).toEqual([website.url]);
    expect(sourceList(documents, [website], 'website', 'pdf').matches).toEqual([]);
    expect(sourceList(documents, [website], 'all', 'scraped').matches).toEqual([]);
  });

  it('only searches the current organization’s inputs', () => {
    const other = {...file, filename: 'Other.pdf'};
    expect(sourceList(documents, [], 'all', 'Guide').matches).toHaveLength(1);
    expect(sourceList([other], [], 'all', 'Guide').matches).toEqual([]);
  });
});
