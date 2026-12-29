import type {EvaluationJob} from '@/lib/api/evaluations';
import {pluralize} from '@/lib/format';

export interface JobView {
  title: string;
  /** Why it stopped. */
  detail?: string;
  /** 0–100, or null when the job does not report how far it is. */
  progress: number | null;
}

export const isJobActive = (job: Pick<EvaluationJob, 'status'>) => job.status === 'queued' || job.status === 'running';

/** What to tell the person about a job that is not finished, or that finished with questions a service outage left open. */
export function describeJob(job: EvaluationJob, askAgain = 0): JobView {
  const generating = job.kind === 'generate';
  if (job.status === 'completed') {
    return {title: `${pluralize(askAgain, 'question')} could not be graded`, detail: 'A service did not work. Continue asks again.', progress: null};
  }
  if (job.status === 'failed') {
    return {title: generating ? 'Question generation stopped' : 'The evaluation stopped', detail: job.error ?? 'Something went wrong.', progress: null};
  }
  if (job.status === 'queued') return {title: 'Waiting for an earlier job to finish', progress: null};
  const total = Math.max(job.total, 1);
  const step = `${Math.min(job.completed + 1, total)} of ${total}`;
  return {title: generating ? `Writing questions · document ${step}` : `Testing question ${step}`, progress: Math.min(100, (job.completed / total) * 100)};
}
