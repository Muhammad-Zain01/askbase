import {z} from 'zod';
import {JobSchema, JobOverviewSchema, type EvalJobOverview} from './evaluations';
import {json, orgBase, request} from './http';

const IngestionJobSchema = JobSchema.extend({
  kind: z.enum(['ingest_file', 'ingest_website', 'discover_website', 'reindex_draft']),
  title: z.string(),
  stage: z.enum(['fetching', 'extracting', 'embedding', 'indexing']).nullable(),
  target_available: z.boolean(),
});

const JobListSchema = z.array(z.union([JobOverviewSchema, IngestionJobSchema]));
export type BackgroundJob = z.infer<typeof JobListSchema>[number];
export const JOB_HISTORY_LIMIT = 100;

export function isEvaluationJob(job: BackgroundJob): job is EvalJobOverview {
  return job.kind === 'generate' || job.kind === 'evaluate';
}

export const listJobs = (orgId: string, signal?: AbortSignal) =>
  request(`${orgBase(orgId)}/jobs?history_limit=${JOB_HISTORY_LIMIT}`, {}, JobListSchema, signal);

export const retryBackgroundJob = (orgId: string, id: string) =>
  request(`${orgBase(orgId)}/jobs/${encodeURIComponent(id)}/retry`, json('POST', {}), JobSchema.pick({status: true, error: true}));
