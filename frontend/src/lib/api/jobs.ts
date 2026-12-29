import {z} from 'zod';
import {JobSchema, type EvaluationJob} from './evaluations';
import {json, orgBase, request} from './http';

const IngestionJobSchema = JobSchema.extend({
  kind: z.enum(['ingest_file', 'ingest_website', 'discover_website', 'reindex_draft']),
  target_id: z.string(),
  stage: z.enum(['fetching', 'extracting', 'embedding', 'indexing']).nullable(),
  target_available: z.boolean(),
});

const JobListSchema = z.array(z.union([JobSchema, IngestionJobSchema]));
export type BackgroundJob = z.infer<typeof JobListSchema>[number];
export const JOB_HISTORY_LIMIT = 100;

export function isEvaluationJob(job: BackgroundJob): job is EvaluationJob {
  return job.kind === 'generate' || job.kind === 'evaluate';
}

export const listJobs = (orgId: string, signal?: AbortSignal) =>
  request(`${orgBase(orgId)}/jobs?history_limit=${JOB_HISTORY_LIMIT}`, {}, JobListSchema, signal);

export const retryBackgroundJob = (orgId: string, id: string) =>
  request(`${orgBase(orgId)}/jobs/${encodeURIComponent(id)}/retry`, json('POST', {}), JobSchema.pick({status: true, error: true}));
