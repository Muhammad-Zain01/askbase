import {afterEach, describe, expect, it, vi} from 'vitest';
import {ApiError} from './http';
import {ingestDocument, listAttempts, listDocuments} from './documents';

const ORG = 'org-1';
const BASE = '/api/v1/orgs/org-1';

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ingestDocument', () => {
  it('posts the file as form data and returns the result', async () => {
    const fetch = respond(202, {filename: 'notes.md', document_id: 'doc-1', job_id: 'job-1'});
    const result = await ingestDocument(ORG, new File(['hello'], 'notes.md'));
    expect(result).toEqual({filename: 'notes.md', document_id: 'doc-1', job_id: 'job-1'});
    const [path, init] = fetch.mock.calls[0]!;
    expect(path).toBe(`${BASE}/ingest`);
    const body = init?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('throws an ApiError with the backend message', async () => {
    respond(415, {detail: 'Upload a PDF, Markdown, or plain text file.'});
    await expect(ingestDocument(ORG, new File(['x'], 'a.docx'))).rejects.toEqual(new ApiError('Upload a PDF, Markdown, or plain text file.', 415));
  });
});

describe('listDocuments', () => {
  it('converts the stored documents to camelCase', async () => {
    respond(200, [
      {
        id: 'doc-1',
        filename: 'handbook.md',
        content_hash: 'abc',
        storage_path: 'uploads/doc-1.md',
        size_bytes: 5023,
        status: 'ready',
        chunk_count: 7,
        last_error: null,
        created_at: '2026-12-01T12:26:30+00:00',
        updated_at: '2026-12-01T12:38:59+00:00',
        attempt_count: 2,
      },
    ]);
    const [document] = await listDocuments(ORG);
    expect(document).toEqual({
      id: 'doc-1',
      filename: 'handbook.md',
      contentHash: 'abc',
      storagePath: 'uploads/doc-1.md',
      sizeBytes: 5023,
      status: 'ready',
      chunkCount: 7,
      lastError: null,
      createdAt: '2026-12-01T12:26:30+00:00',
      updatedAt: '2026-12-01T12:38:59+00:00',
      attemptCount: 2,
    });
  });

  it('rejects an unknown status', async () => {
    respond(200, [{id: 'x', filename: 'a', content_hash: '', storage_path: '', size_bytes: 1, status: 'archived', chunk_count: 0, last_error: null, created_at: '', updated_at: '', attempt_count: 0}]);
    await expect(listDocuments(ORG)).rejects.toThrow(/does not understand/);
  });
});

describe('listAttempts', () => {
  it('requests the attempts for an encoded document id', async () => {
    const fetch = respond(200, [
      {id: 'a1', document_id: 'doc 1', attempt_number: 1, status: 'failed', started_at: 's', finished_at: null, error: 'Qdrant indexing failed.'},
    ]);
    const [attempt] = await listAttempts(ORG, 'doc 1');
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/documents/doc%201/attempts`);
    expect(attempt).toEqual({id: 'a1', documentId: 'doc 1', attemptNumber: 1, status: 'failed', startedAt: 's', finishedAt: null, error: 'Qdrant indexing failed.'});
  });

  it('passes on the not-found message', async () => {
    respond(404, {detail: 'Document not found.'});
    await expect(listAttempts(ORG, 'missing')).rejects.toEqual(new ApiError('Document not found.', 404));
  });
});
