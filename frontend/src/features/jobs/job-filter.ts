import {isEvaluationJob, type BackgroundJob} from '@/lib/api/jobs';

export type JobStatusFilter = 'all' | 'active' | 'failed' | 'completed';
export type JobKindFilter = 'all' | 'ingestion' | 'evaluation';

/** The jobs that pass both toolbar filters, in their original order. "Active" means queued or running. */
export function filterJobs(jobs: BackgroundJob[], status: JobStatusFilter, kind: JobKindFilter): BackgroundJob[] {
  return jobs.filter((job) => {
    const statusMatch = status === 'all' || (status === 'active' ? job.status === 'queued' || job.status === 'running' : job.status === status);
    const kindMatch = kind === 'all' || (kind === 'evaluation') === isEvaluationJob(job);
    return statusMatch && kindMatch;
  });
}
