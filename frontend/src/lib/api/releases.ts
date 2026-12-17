import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const ReleaseSchema = z
  .object({
    name: z.string().nullable(),
    number: z.number().int().positive(),
    created_at: z.string(),
    point_count: z.number().int().nonnegative(),
    in_use: z.boolean(),
    settings: z.object({
      chat_model: z.string(),
      embedding_model: z.string(),
      chunk_size: z.number().int(),
      chunk_overlap: z.number().int(),
      top_k: z.number().int(),
    }),
  })
  .transform((row) => ({
    name: row.name,
    number: row.number,
    createdAt: row.created_at,
    passageCount: row.point_count,
    /** True while a channel serves it or a queued or running evaluation targets it: it cannot be deleted. */
    inUse: row.in_use,
    /** What the release answers with, frozen when it was published. */
    settings: {
      chatModel: row.settings.chat_model,
      embeddingModel: row.settings.embedding_model,
      chunkSize: row.settings.chunk_size,
      chunkOverlap: row.settings.chunk_overlap,
      topK: row.settings.top_k,
    },
  }));

export type Release = z.output<typeof ReleaseSchema>;

const base = (orgId: string) => `${orgBase(orgId)}/releases`;

/** Every release still kept, newest first. */
export const listReleases = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, z.array(ReleaseSchema), signal);

/** Copies the draft into a new release. Channels that follow the latest release serve it at once. */
export const publishRelease = (orgId: string, name?: string) =>
  request(base(orgId), json('POST', {name: name?.trim() || undefined}), ReleaseSchema);

export const deleteRelease = (orgId: string, number: number) =>
  requestNoContent(`${base(orgId)}/${number}`, {method: 'DELETE'});
