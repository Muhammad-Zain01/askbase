import type {DocumentRecord} from '@/lib/api';

export interface LibrarySummary {
  documents: number;
  /** Passages in documents that are ready to search. */
  passages: number;
  ready: number;
  failed: number;
  processing: number;
}

export function summarizeLibrary(documents: DocumentRecord[]): LibrarySummary {
  const summary: LibrarySummary = {documents: documents.length, passages: 0, ready: 0, failed: 0, processing: 0};
  for (const document of documents) {
    if (document.status === 'ready') {
      summary.ready += 1;
      summary.passages += document.chunkCount;
    } else if (document.status === 'failed') {
      summary.failed += 1;
    } else if (document.status === 'processing') {
      summary.processing += 1;
    }
  }
  return summary;
}
