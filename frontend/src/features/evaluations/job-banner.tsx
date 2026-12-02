import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Progress} from '@/ui/progress';
import {useNow} from '@/lib/use-now';
import type {EvalJob} from '@/lib/api/evaluations';
import {describeJob, isJobActive} from './jobs';

/** Live status for background jobs that matter on this screen: running ones with progress, failed ones with a retry. */
export function JobBanner({jobs, retrying, onRetry}: {jobs: EvalJob[]; retrying: boolean; onRetry: (job: EvalJob) => void}) {
  const shown = jobs.filter((job) => job.status !== 'completed');
  const now = useNow(shown.some(isJobActive));
  if (!shown.length) return null;
  return (
    <div className="space-y-2" aria-live="polite">
      {shown.map((job) => {
        const view = describeJob(job, now);
        return (
          <Alert
            key={job.id}
            tone={view.tone === 'danger' ? 'danger' : 'info'}
            title={view.title}
            action={
              view.canRetry ? (
                <Button size="xs" variant="outline" loading={retrying} onClick={() => onRetry(job)}>
                  Retry
                </Button>
              ) : undefined
            }
          >
            {view.detail}
            {view.progress !== null ? <Progress className="mt-2" value={view.progress} label={view.title} /> : null}
          </Alert>
        );
      })}
    </div>
  );
}
