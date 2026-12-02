import type {EvalJob} from '@/lib/api/evaluations';
import {formatElapsed} from '@/lib/format';

export interface JobView {
  title: string;
  detail: string;
  tone: 'info' | 'danger';
  /** 0–100 when the job reports real progress, otherwise null. */
  progress: number | null;
  canRetry: boolean;
}

export const isJobActive = (job: Pick<EvalJob, 'status'>) => job.status === 'queued' || job.status === 'running';

/**
 * What to tell the person about a background job. Generation reports no progress until it finishes (one model call
 * writes all the questions), so it shows elapsed time instead of a bar that would sit at zero.
 */
export function describeJob(job: EvalJob, now: number): JobView {
  const elapsed = formatElapsed(now - Date.parse(job.created_at));
  const generating = job.kind === 'generate';
  if (job.status === 'failed') {
    return {
      title: generating ? 'Question generation failed' : 'The evaluation stopped',
      detail: `${job.error ?? 'Something went wrong.'}${generating ? '' : ' Questions already answered are kept; retrying continues with the rest.'}`,
      tone: 'danger',
      progress: null,
      canRetry: true,
    };
  }
  if (job.status === 'queued') {
    return {
      title: generating ? 'Waiting to generate questions' : 'Waiting to start the evaluation',
      detail: `Queued for ${elapsed}. It starts as soon as the earlier job finishes.`,
      tone: 'info',
      progress: null,
      canRetry: false,
    };
  }
  if (generating) {
    return {
      title: 'Generating questions…',
      detail: `${elapsed} so far. A model is reading the document and writing questions, answers and quotes. Longer documents take longer.`,
      tone: 'info',
      progress: null,
      canRetry: false,
    };
  }
  const total = Math.max(job.total, 1);
  return {
    title: `Answering and scoring question ${Math.min(job.completed + 1, total)} of ${total}`,
    detail: `${elapsed} so far. Each question goes through the real chat pipeline, then a judge model scores the answer.`,
    tone: 'info',
    progress: Math.min(100, (job.completed / total) * 100),
    canRetry: false,
  };
}
