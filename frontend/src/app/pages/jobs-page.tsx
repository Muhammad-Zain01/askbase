import {useState} from 'react';
import {ChartNoAxesColumn, FileText, Globe, ListTodo, LoaderCircle, RefreshCw, RotateCw, SearchX, Sparkles, type LucideIcon} from 'lucide-react';
import {Link} from 'react-router';
import {isJobActive} from '@/features/evaluations/jobs';
import {filterJobs, type JobKindFilter, type JobStatusFilter} from '@/features/jobs/job-filter';
import {useJobs} from '@/features/jobs/jobs-context';
import {isEvaluationJob, JOB_HISTORY_LIMIT, retryBackgroundJob, type BackgroundJob} from '@/lib/api/jobs';
import {errorMessage} from '@/lib/api/http';
import {formatDateTime, formatDuration, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge, type BadgeTone} from '@/ui/badge';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Progress} from '@/ui/progress';
import {Select} from '@/ui/select';
import {RoundIcon} from '@/ui/round-icon';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {Tile, TileTable, TileToolbar} from '@/ui/tile';
import {toast} from '@/ui/toast';
import {Tooltip} from '@/ui/tooltip';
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

const ICON: Record<BackgroundJob['kind'], LucideIcon> = {
  generate: Sparkles,
  evaluate: ChartNoAxesColumn,
  ingest_file: FileText,
  ingest_website: Globe,
  discover_website: Globe,
  reindex_draft: RefreshCw,
};

const STAGE = {fetching: 'Fetching pages', extracting: 'Extracting and chunking', embedding: 'Generating embeddings', indexing: 'Indexing passages'};

/** What a job reports about its progress: a sentence, and a 0-100 figure when there is a total to measure against. */
function progressOf(job: BackgroundJob): {summary: string; percent: number | null} | null {
  const percent = job.total > 0 ? Math.round(100 * job.completed / job.total) : null;
  if (!isEvaluationJob(job)) {
    if (job.kind === 'discover_website') {
      if (job.status === 'queued' || job.status === 'failed') return null;
      return {summary: job.status === 'running' && job.completed === 0 ? 'Finding URLs…' : `${pluralize(job.completed, 'page')} found`, percent: null};
    }
    if (job.completed === 0 && (job.status === 'queued' || (job.status === 'failed' && !job.stage))) return null;
    const unit = job.kind === 'ingest_website' ? 'discovered page' : job.kind === 'reindex_draft' ? 'document' : 'stage';
    const stage = job.stage ? `${STAGE[job.stage]} · ` : '';
    return {summary: `${stage}${job.completed} of ${pluralize(job.total, unit)}`, percent};
  }
  if (job.kind === 'generate') {
    if (job.status === 'running') return {summary: 'Generating questions…', percent: null};
    return job.status === 'completed' ? {summary: `${pluralize(job.completed, 'question')} generated`, percent: null} : null;
  }
  if (job.total <= 0 || (job.completed === 0 && job.status !== 'running')) return null;
  return {summary: `${job.completed} of ${pluralize(job.total, 'question')}`, percent};
}

function JobProgress({job}: {job: BackgroundJob}) {
  const progress = progressOf(job);
  if (!progress) return <span className="text-muted">—</span>;
  const {summary, percent} = progress;
  return (
    <div className="w-44 max-w-full space-y-1" title={summary}>
      {percent !== null ? (
        <div className="flex items-center gap-2">
          <Progress value={percent} label={summary} className="h-1" tone={job.status === 'failed' ? 'danger' : job.status === 'completed' ? 'success' : 'primary'} />
          <span className="w-8 shrink-0 text-right text-xs tabular-nums">{percent}%</span>
        </div>
      ) : null}
      <p className="flex items-center gap-1.5 truncate text-2xs text-muted">
        {job.status === 'running' && percent === null ? <LoaderCircle className="size-3 shrink-0 text-muted motion-safe:animate-spin" aria-hidden /> : null}
        <span className="truncate">{summary}</span>
      </p>
    </div>
  );
}

function jobLink(job: BackgroundJob) {
  if (!isEvaluationJob(job)) {
    if (!job.target_available || job.kind === 'discover_website' || job.kind === 'reindex_draft') return null;
    return job.kind === 'ingest_file' ? '/knowledge' : `/knowledge/sources/${encodeURIComponent(job.target_id)}`;
  }
  if (job.kind === 'evaluate') return `/evaluations/reports/${encodeURIComponent(job.target_id)}`;
  const query = job.document_id ? `?${new URLSearchParams({document: job.document_id})}` : '';
  return `/evaluations/questions${query}`;
}

const STATUS_OPTIONS: {value: JobStatusFilter; label: string}[] = [
  {value: 'all', label: 'All'},
  {value: 'active', label: 'Active'},
  {value: 'failed', label: 'Failed'},
  {value: 'completed', label: 'Completed'},
];
const KIND_OPTIONS = [
  {value: 'all', label: 'All types'},
  {value: 'ingestion', label: 'Ingestion'},
  {value: 'evaluation', label: 'Evaluation'},
];

export function JobsPage() {
  const orgId = useOrgId();
  const jobs = useJobs();
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);
  const [status, setStatus] = useState<JobStatusFilter>('all');
  const [kind, setKind] = useState<JobKindFilter>('all');
  const list = jobs.data ?? [];
  const shown = filterJobs(list, status, kind);

  const retry = async (job: BackgroundJob) => {
    if (retrying) return;
    setRetrying(job.id);
    setRetryError(null);
    try {
      const result = await retryBackgroundJob(orgId, job.id);
      if (result.status === 'failed') setRetryError(result.error ?? 'Could not queue the job.');
      else toast.success('Job queued for retry');
    } catch (caught) {
      setRetryError(errorMessage(caught));
    } finally {
      jobs.reload();
      setRetrying(null);
    }
  };

  return (
    <ScrollPage>
      <PageHeader
        title="Jobs"
        info="Background work: ingestion, question generation and evaluation runs. Queued and running jobs appear first."
      />
      {retryError && <Alert tone="danger" title="Could not retry job">{retryError}</Alert>}
      {jobs.error ? (
        <Alert tone="danger" title="Could not refresh jobs" action={<Button variant="outline" size="sm" onClick={jobs.reload}>Try again</Button>}>
          {jobs.error}
        </Alert>
      ) : null}
      {jobs.loading ? <Skeleton className="h-36 rounded-xl" role="status" aria-label="Loading jobs" /> : null}
      {!jobs.loading && !jobs.error && list.length === 0 ? (
        <Tile>
          <EmptyState icon={<ListTodo aria-hidden />} title="No jobs yet" description="Add a source, generate questions, or run an evaluation to see its status here.">
            <Link to="/knowledge" className={buttonVariants({variant: 'outline', size: 'sm'})}>Go to Knowledge</Link>
          </EmptyState>
        </Tile>
      ) : null}
      {list.length > 0 ? (
        <Tile>
          <TileToolbar>
            <Segmented<JobStatusFilter> size="sm" aria-label="Filter by status" value={status} onValueChange={setStatus} options={STATUS_OPTIONS} />
            <Select pill aria-label="Filter by type" className="sm:ml-auto" value={kind} onValueChange={(value) => setKind(value as JobKindFilter)} options={KIND_OPTIONS} />
            <span role="status" className="sr-only">{shown.length === list.length ? pluralize(list.length, 'job') : `${shown.length} of ${pluralize(list.length, 'job')}`}</span>
          </TileToolbar>
          {shown.length ? (
            <TileTable><Table stack aria-label="Background jobs">
              <TableHead>
                <TableRow>
                  <TableHeaderCell scope="col" className="w-full">Job</TableHeaderCell>
                  <TableHeaderCell scope="col">Status</TableHeaderCell>
                  <TableHeaderCell scope="col">Progress</TableHeaderCell>
                  <TableHeaderCell scope="col">Started</TableHeaderCell>
                  <TableHeaderCell scope="col" className="text-right">Duration</TableHeaderCell>
                  <TableHeaderCell scope="col"><span className="sr-only">Actions</span></TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {shown.map((job) => {
                  const link = jobLink(job);
                  const target = isEvaluationJob(job) ? job.document_name : job.title;
                  const duration = formatDuration(job.created_at, job.finished_at ?? null);
                  const Icon = ICON[job.kind];
                  const failure = job.status === 'failed' ? (job.error ?? 'The job failed.') : null;
                  return (
                    <TableRow key={job.id}>
                      <TableCell className="min-w-52 max-w-0">
                        <div className="flex min-w-0 items-center gap-3">
                        <RoundIcon><Icon /></RoundIcon>
                        <div className="min-w-0">
                        {link ? <Link to={link} className="focus-ring rounded-sm font-medium hover:text-primary">{LABEL[job.kind]}</Link> :
                          <span className="font-medium">{LABEL[job.kind]}</span>}
                        {target ? <p className="truncate text-2xs text-muted" title={target}>{target}</p> : null}
                        {failure ? (
                          <Tooltip label={<span className="block max-w-80 whitespace-normal wrap-anywhere">{failure}</span>}>
                            <p tabIndex={0} className="focus-ring truncate rounded-sm text-xs text-danger">{failure}</p>
                          </Tooltip>
                        ) : null}
                        </div>
                        </div>
                      </TableCell>
                      <TableCell data-label="Status"><Badge dot tone={STATUS[job.status].tone}>{STATUS[job.status].label}</Badge></TableCell>
                      <TableCell data-label="Progress"><JobProgress job={job} /></TableCell>
                      <TableCell data-label="Started" className="whitespace-nowrap text-xs tabular-nums text-muted"><time dateTime={job.created_at}>{formatDateTime(job.created_at)}</time></TableCell>
                      <TableCell data-label="Duration" className="whitespace-nowrap text-right text-xs tabular-nums text-muted">{duration ?? '—'}</TableCell>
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
            </Table></TileTable>
          ) : (
            <EmptyState icon={<SearchX aria-hidden />} title="No matching jobs" description="Try another status or type.">
              <Button variant="outline" size="sm" onClick={() => { setStatus('all'); setKind('all'); }}>Clear filters</Button>
            </EmptyState>
          )}
        </Tile>
      ) : null}
      {list.filter((job) => !isJobActive(job)).length >= JOB_HISTORY_LIMIT ? (
        <p className="px-1 text-xs text-muted">Showing the {JOB_HISTORY_LIMIT} most recent completed or failed jobs.</p>
      ) : null}
    </ScrollPage>
  );
}
