import {z} from 'zod';
import {orgBase, request, requestNoContent} from './http';

const IngestionResultSchema = z.object({
  filename: z.string(),
  document_id: z.string(),
  job_id: z.string(),
});

// The backend sends snake_case; the window works in camelCase. Each schema converts once, here.
const DocumentRecordSchema = z
  .object({
    id: z.string(),
    filename: z.string(),
    content_hash: z.string(),
    storage_path: z.string(),
    size_bytes: z.number().int().nonnegative(),
    status: z.enum(['pending', 'processing', 'ready', 'failed']),
    chunk_count: z.number().int().nonnegative(),
    last_error: z.string().nullable(),
    created_at: z.string(),
    updated_at: z.string(),
    attempt_count: z.number().int().nonnegative(),
    source_id: z.string().optional(),
  })
  .transform((row) => ({
    id: row.id,
    filename: row.filename,
    contentHash: row.content_hash,
    storagePath: row.storage_path,
    sizeBytes: row.size_bytes,
    status: row.status,
    chunkCount: row.chunk_count,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    attemptCount: row.attempt_count,
    ...(row.source_id ? {sourceId: row.source_id} : {}),
  }));

const IngestionAttemptSchema = z
  .object({
    id: z.string(),
    document_id: z.string(),
    attempt_number: z.number().int().positive(),
    status: z.enum(['processing', 'succeeded', 'failed']),
    started_at: z.string(),
    finished_at: z.string().nullable(),
    error: z.string().nullable(),
  })
  .transform((row) => ({
    id: row.id,
    documentId: row.document_id,
    attemptNumber: row.attempt_number,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    error: row.error,
  }));

export type IngestionResult = z.infer<typeof IngestionResultSchema>;
/** A stored document, from GET /documents. */
export type DocumentRecord = z.output<typeof DocumentRecordSchema>;
export type DocumentStatus = DocumentRecord['status'];
/** One try at indexing a document, from GET /documents/{id}/attempts. */
export type IngestionAttempt = z.output<typeof IngestionAttemptSchema>;
export type AttemptStatus = IngestionAttempt['status'];

/** Uploads one file and receives its queued indexing job. */
export function ingestDocument(orgId: string, file: File, signal?: AbortSignal): Promise<IngestionResult> {
  const body = new FormData();
  body.append('file', file);
  return request(`${orgBase(orgId)}/ingest`, {method: 'POST', body}, IngestionResultSchema, signal);
}

/** Every stored document, newest first. */
export function listDocuments(orgId: string, signal?: AbortSignal): Promise<DocumentRecord[]> {
  return request(`${orgBase(orgId)}/documents`, {method: 'GET'}, z.array(DocumentRecordSchema), signal);
}

export function deleteDocument(orgId: string, documentId: string): Promise<void> {
  return requestNoContent(`${orgBase(orgId)}/documents/${encodeURIComponent(documentId)}`, {method: 'DELETE'});
}

/** Every indexing attempt for one document, oldest first. */
export function listAttempts(orgId: string, documentId: string, signal?: AbortSignal): Promise<IngestionAttempt[]> {
  return request(`${orgBase(orgId)}/documents/${encodeURIComponent(documentId)}/attempts`, {method: 'GET'}, z.array(IngestionAttemptSchema), signal);
}
