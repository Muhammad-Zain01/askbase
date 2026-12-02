import {describe, expect, it} from 'vitest';
import type {DocumentRecord} from '@/lib/api';
import {summarizeLibrary} from './library';

const document = (status: DocumentRecord['status'], chunkCount: number): DocumentRecord => ({
  id: status,
  filename: `${status}.md`,
  contentHash: '',
  storagePath: '',
  sizeBytes: 1,
  status,
  chunkCount,
  lastError: null,
  createdAt: '',
  updatedAt: '',
  attemptCount: 1,
});

describe('summarizeLibrary', () => {
  it('counts passages only from ready documents', () => {
    // A failed re-index keeps its old chunk count, but those passages are not counted as searchable here.
    expect(summarizeLibrary([document('ready', 7), document('failed', 3), document('processing', 0), document('pending', 0)])).toEqual({
      documents: 4,
      passages: 7,
      ready: 1,
      failed: 1,
      processing: 1,
    });
  });

  it('is all zeros for an empty library', () => {
    expect(summarizeLibrary([])).toEqual({documents: 0, passages: 0, ready: 0, failed: 0, processing: 0});
  });
});
