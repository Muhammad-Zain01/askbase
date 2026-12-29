import {useState} from 'react';
import {useJobs} from '@/features/jobs/jobs-context';
import {useOrgId} from '@/features/organizations/organization-context';
import type {EvaluationJob} from '@/lib/api/evaluations';
import {errorMessage} from '@/lib/api/http';
import {retryBackgroundJob} from '@/lib/api/jobs';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Progress} from '@/ui/progress';
import {describeJob, isJobActive} from './jobs';

/** The progress of a job, or why it stopped with a way to continue it. A finished run can have questions to ask again. */
export function JobBanner({job, askAgain, onRetried}: {job: EvaluationJob; askAgain?: number; onRetried: () => void}) {
  const orgId = useOrgId();
  const jobs = useJobs();
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const view = describeJob(job, askAgain);
  const active = isJobActive(job);

  const retry = async () => {
    setRetrying(true);
    setError('');
    try {
      await retryBackgroundJob(orgId, job.id);
      jobs.reload();
      onRetried();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div aria-live="polite">
      <Alert
        tone={active ? 'info' : job.status === 'failed' ? 'danger' : 'warning'}
        title={view.title}
        action={!active ? <Button size="xs" variant="outline" loading={retrying} onClick={() => void retry()}>Continue</Button> : undefined}
      >
        {error || view.detail}
        {view.progress !== null ? <Progress className="mt-1.5" value={view.progress} label={view.title} /> : null}
      </Alert>
    </div>
  );
}
