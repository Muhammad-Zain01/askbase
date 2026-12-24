import {z} from 'zod';
import {orgBase, request} from './http';

const ReleaseSchema = z
  .object({
    current: z.string(),
    update: z.object({version: z.string(), published_at: z.string(), notes: z.string(), url: z.url({protocol: /^https$/})}).nullable(),
  })
  .transform(({current, update}) => ({
    /** The AskBase version this installation runs. */
    current,
    /** The newer release it could update to, or null when it is up to date or the check is off. */
    update: update && {version: update.version, publishedAt: update.published_at, notes: update.notes, url: update.url},
  }));

export type ReleaseStatus = z.output<typeof ReleaseSchema>;
export type Update = NonNullable<ReleaseStatus['update']>;

export const getRelease = (orgId: string, signal?: AbortSignal) => request(`${orgBase(orgId)}/release`, {}, ReleaseSchema, signal);
