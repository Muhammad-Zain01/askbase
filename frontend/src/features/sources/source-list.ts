import type {DocumentRecord} from '@/lib/api';
import type {WebsiteSource} from '@/lib/api/sources';

export type SourceRow = {kind: 'document'; value: DocumentRecord} | {kind: 'website'; value: WebsiteSource};
export type SourceFilter = 'all' | SourceRow['kind'];
export const sourceName = (row: SourceRow) => row.kind === 'document' ? row.value.filename : row.value.url;
const dateOf = (row: SourceRow) => row.kind === 'document' ? row.value.createdAt : row.value.created_at;

/** A scraped page belongs to its website. Only standalone uploads appear as documents. */
export function sourceList(documents: DocumentRecord[], websites: WebsiteSource[], filter: SourceFilter, search: string) {
  const files = documents.filter(file => !file.sourceId);
  const query = search.trim().toLowerCase();
  const rows: SourceRow[] = [
    ...files.map((value): SourceRow => ({kind: 'document', value})),
    ...websites.map((value): SourceRow => ({kind: 'website', value})),
  ];
  const matches = rows.filter(row =>
    (filter === 'all' || filter === row.kind) && sourceName(row).toLowerCase().includes(query),
  );
  return {
    matches: matches.sort((a, b) => dateOf(b).localeCompare(dateOf(a))),
    counts: {all: rows.length, document: files.length, website: websites.length},
  };
}
