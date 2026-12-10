import {useState} from 'react';
import {ListTodo, LoaderCircle, RotateCw} from 'lucide-react';
import {Link} from 'react-router';
import {isJobActive} from '@/features/evaluations/jobs';
import {useJobs} from '@/features/jobs/jobs-context';
import {isEvaluationJob, JOB_HISTORY_LIMIT, retryBackgroundJob, type BackgroundJob} from '@/lib/api/jobs';
import {errorMessage} from '@/lib/api/http';
import {formatDateTime, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge, type BadgeTone} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Progress} from '@/ui/progress';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {useOrgId} from '@/features/organizations/organization-context';

const STATUS: Record<BackgroundJob['status'], {label: string; tone: BadgeTone}> = {
  queued: {label: 'Queued', tone: 'neutral'},
  running: {label: 'Running', tone: 'primary'},
  completed: {label: 'Completed', tone: 'success'},
  failed: {label: 'Failed', tone: 'danger'},
};

const LABEL: Record<BackgroundJob['kind'], string> = {
  generate: 'Question generation',
  evaluate: 'Evaluation run',
  ingest_file: 'File ingestion',
  ingest_website: 'Website ingestion',
  discover_website: 'Website discovery',
  reindex_draft: 'Index documents again',
};

const STAGE = {fetching: 'Fetching pages', extracting: 'Extracting and chunking', embedding: 'Generating embeddings', indexing: 'Indexing passages'};

function JobProgress({job}: {job: BackgroundJob}) {
  if (!isEvaluationJob(job)) {
    if (job.kind === 'discover_website') {
      if (job.status === 'queued' || job.status === 'failed') return '—';
      return job.status === 'running' && job.completed === 0 ? 'Finding URLs…' : `${pluralize(job.completed, 'page')} found`;
    }
    const website = job.kind === 'ingest_website';
    const documents = job.kind === 'reindex_draft';
    const progress = website
      ? `${job.completed} of ${pluralize(job.total, 'discovered page')} processed`
      : documents
        ? `${job.completed} of ${pluralize(job.total, 'document')} processed`
        : `${job.completed} of ${pluralize(job.total, 'stage')} completed`;
    if (job.completed === 0 && (job.status === 'queued' || (job.status === 'failed' && !job.stage))) return '—';
    return (
      <div className="w-48 space-y-1.5 whitespace-normal">
        {job.stage ? <p className="font-medium text-fg">{STAGE[job.stage]}</p> : null}
        {job.status === 'running' || website || documents ? <p className="tabular-nums">{progress}</p> : null}
        {job.status === 'running' && job.total > 0 ? <Progress value={100 * job.completed / job.total} label={progress} /> : null}
        {!website && !documents && job.status === 'completed' ? <p>Indexed</p> : null}
      </div>
    );
  }
  if (job.kind === 'generate') {
    if (job.status === 'running') {
      return (
        <span className="inline-flex items-center gap-1.5">
          <LoaderCircle className="size-3.5 text-primary motion-safe:animate-spin" aria-hidden />
          Generating questions
        </span>
      );
    }
    return job.status === 'completed' ? `${pluralize(job.completed, 'question')} generated` : '—';
  }
  if (job.total <= 0 || (job.completed === 0 && job.status !== 'running')) return '—';
  const progress = `${job.completed} of ${pluralize(job.total, 'question')} processed`;
  return (
    <div className="w-40 space-y-1.5">
      <p className="tabular-nums">{progress}</p>
      {job.status === 'running' ? <Progress value={100 * job.completed / job.total} label={progress} /> : null}
    </div>
  );
}

function jobLink(job: BackgroundJob) {
  if (!isEvaluationJob(job)) {
    if (!job.target_available || job.kind === 'discover_website' || job.kind === 'reindex_draft') return null;
    return job.kind === 'ingest_file' ? '/ingestion' : `/ingestion/sources/${encodeURIComponent(job.target_id)}`;
  }
  if (job.kind === 'evaluate') return `/evaluations/reports/${encodeURIComponent(job.target_id)}`;
  const query = job.document_id ? `?${new URLSearchParams({document: job.document_id})}` : '';
  return `/evaluations/questions${query}`;
}

export function JobsPage() {
  const orgId = useOrgId();
  const jobs = useJobs();
  const [retrying, setRetrying] = useState<string | null>(null);
  const list = jobs.data ?? [];

  const retry = async (job: BackgroundJob) => {
    if (retrying) return;
    setRetrying(job.id);
    try {
      const result = await retryBackgroundJob(orgId, job.id);
      if (result.status === 'failed') toast.error(result.error ?? 'Could not queue the job.');
      else toast.success('Job queued for retry');
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      jobs.reload();
      setRetrying(null);
    }
  };

  return (
    <ScrollPage>
      <PageHeader
        title="Jobs"
        description={jobs.data ? pluralize(jobs.activeCount, 'active job') : undefined}
        info="Background work: ingestion, question generation and evaluation runs. Queued and running jobs appear first."
      />
      {jobs.error ? (
        <Alert tone="danger" title="Could not refresh jobs" action={<Button variant="outline" size="sm" onClick={jobs.reload}>Try again</Button>}>
          {jobs.error}
        </Alert>
      ) : null}
      {jobs.loading ? <Skeleton className="h-36" role="status" aria-label="Loading jobs" /> : null}
      {!jobs.loading && !jobs.error && list.length === 0 ? (
        <div className="rounded-lg border border-border">
          <EmptyState icon={<ListTodo aria-hidden />} title="No jobs yet" description="Add a source, generate questions, or run an evaluation to see its status here.">
            <Link to="/ingestion" className={buttonVariants({variant: 'outline'})}>Go to Ingestion</Link>
          </EmptyState>
        </div>
      ) : null}
      {list.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-border bg-surface shadow-xs [--pad:1rem] sm:[--pad:1.25rem]">
          <Table aria-label="Background jobs" className="min-w-[680px]">
            <TableHead>
              <TableRow>
                <TableHeaderCell scope="col" className="w-full">Job</TableHeaderCell>
                <TableHeaderCell scope="col">Status</TableHeaderCell>
                <TableHeaderCell scope="col">Progress</TableHeaderCell>
                <TableHeaderCell scope="col">Created</TableHeaderCell>
                <TableHeaderCell scope="col"><span className="sr-only">Actions</span></TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {list.map((job) => {
                const link = jobLink(job);
                const title = isEvaluationJob(job) ? job.document_name : job.title;
                return (
                <TableRow key={job.id}>
                  <TableCell className="min-w-52 py-3">
                    {link ? <Link to={link} className="focus-ring rounded-sm font-medium hover:text-primary hover:underline">{LABEL[job.kind]}</Link> :
                      <span className="font-medium">{LABEL[job.kind]}</span>}
                    {title ? <p className="mt-0.5 break-all text-xs text-muted">{title}</p> : null}
                    {job.status === 'failed' ? <p className="mt-1 text-xs text-danger [overflow-wrap:anywhere]">{job.error ?? 'The job failed.'}</p> : null}
                  </TableCell>
                  <TableCell><Badge dot tone={STATUS[job.status].tone}>{STATUS[job.status].label}</Badge></TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted"><JobProgress job={job} /></TableCell>
                  <TableCell className="whitespace-nowrap text-xs text-muted"><time dateTime={job.created_at}>{formatDateTime(job.created_at)}</time></TableCell>
                  <TableCell>
                    {job.status === 'failed' && (isEvaluationJob(job) || job.target_available) ? (
                      <Button size="xs" variant="outline" loading={retrying === job.id} disabled={retrying !== null} onClick={() => void retry(job)}>
                        {retrying === job.id ? null : <RotateCw aria-hidden />} Retry
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {list.filter((job) => !isJobActive(job)).length >= JOB_HISTORY_LIMIT ? (
        <p className="text-xs text-muted">Showing the {JOB_HISTORY_LIMIT} most recent completed or failed jobs.</p>
      ) : null}
    </ScrollPage>
  );
}
