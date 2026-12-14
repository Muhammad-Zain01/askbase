import {useEffect, useRef, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router';
import {ListChecks, LoaderCircle, Play, Plus, Search, Sparkles} from 'lucide-react';
import {useDocuments} from '@/features/documents/documents-context';
import {GenerateWizard} from '@/features/evaluations/generate-wizard';
import {GuideSheet} from '@/features/evaluations/guide-sheet';
import {isJobActive} from '@/features/evaluations/jobs';
import {JobBanner} from '@/features/evaluations/job-banner';
import {useJobs} from '@/features/jobs/jobs-context';
import {NewQuestionDrawer} from '@/features/evaluations/new-question-drawer';
import {QuestionDrawer} from '@/features/evaluations/question-drawer';
import {QuestionsTable} from '@/features/evaluations/questions-table';
import {RunDialog} from '@/features/evaluations/run-dialog';
import {useEvalSettings, useQuestions} from '@/features/evaluations/use-evaluation-data';
import {MAX_ROWS, PAGE_SIZE, parseQuestionFilters, withParams} from '@/features/evaluations/url-state';
import {useAppSettings} from '@/features/settings/use-app-settings';
import {errorMessage} from '@/lib/api/http';
import * as api from '@/lib/api/evaluations';
import {isEvaluationJob, retryBackgroundJob} from '@/lib/api/jobs';
import type {CaseInput, EvalQuestion, ReviewStatus} from '@/lib/api/evaluations';
import {pluralize} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {EmptyState} from '@/ui/empty-state';
import {Input} from '@/ui/input';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {useOrgId} from '@/features/organizations/organization-context';

const ALL = 'all';
type StatusChoice = ReviewStatus | typeof ALL;

export function EvaluationQuestionsPage() {
  const orgId = useOrgId();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const filters = parseQuestionFilters(params);
  const questionId = params.get('question') ?? '';
  const {documents} = useDocuments();
  const ingested = (documents ?? []).filter((d) => d.status === 'ready');
  const defaults = useEvalSettings();
  const app = useAppSettings();
  const chat = app.state.status === 'loaded' ? app.state.settings : undefined;

  const jobs = useJobs();
  const generationJobs = (jobs.data ?? []).filter(isEvaluationJob).filter((job) => job.kind === 'generate');
  const [submittedJob, setSubmittedJob] = useState<{id: string; submission: number} | null>(null);
  // The overview may still show an earlier response after starting or retrying a job.
  const trackedJob = useResource(submittedJob ? `generation:${submittedJob.id}:${submittedJob.submission}` : null,
    (signal) => api.getJob(orgId, submittedJob?.id ?? '', signal),
    (job) => !job || isJobActive(job) ? 3000 : null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [actionError, setActionError] = useState('');
  // After a save the drawer shows the server's answer even if the current filter no longer lists the question.
  const [saved, setSaved] = useState<EvalQuestion | null>(null);
  const trackingActive = submittedJob !== null && (!trackedJob.data || isJobActive(trackedJob.data));
  const generating = starting || retrying || trackingActive || generationJobs.some(isJobActive);
  const locked = jobs.loading || generating;
  const finished = generationJobs.filter((job) => job.status === 'completed').map((job) => job.id).join(',');
  const list = useQuestions(filters, !locked, finished);
  const failedJobs: api.EvalJob[] = generationJobs.filter((job) => job.status === 'failed');
  const trackedFailure = trackedJob.data?.status === 'failed' ? trackedJob.data : null;
  if (trackedFailure && !generationJobs.some((job) => job.id === trackedFailure.id)) {
    failedJobs.push(trackedFailure);
  }

  const [search, setSearch] = useState(filters.search);
  const [wasLocked, setWasLocked] = useState(locked);
  if (locked !== wasLocked) {
    setWasLocked(locked);
    if (locked) {
      setSearch(filters.search);
      setAdding(false);
      setRunOpen(false);
      if (!starting) setWizardOpen(false);
    }
  }

  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (locked) window.clearTimeout(timer.current);
  }, [locked]);
  const change = (patch: Record<string, string | undefined>, replace = true) => setParams(withParams(params, patch), {replace});
  const onSearch = (value: string) => {
    setSearch(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => change({search: value.trim() || undefined, rows: undefined}), 300);
  };

  const data = list.data;
  const items = data?.items ?? [];
  const open = (saved?.id === questionId ? saved : undefined) ?? items.find((item) => item.id === questionId) ?? null;
  const counts = data?.counts ?? {pending: 0, approved: 0, rejected: 0};
  const everything = counts.pending + counts.approved + counts.rejected;
  const filtered = !!(filters.documentId || filters.status || filters.search);
  const statusChoice: StatusChoice = filters.status || ALL;
  const defaultDocumentId = filters.documentId || ingested[0]?.id || '';

  const closeDrawer = () => {
    setSaved(null);
    change({question: undefined}, false);
  };
  const saveQuestion = async (item: EvalQuestion, body: CaseInput) => {
    const result = await api.saveCase(orgId, {id: item.id, dataset_id: item.dataset_id, ...body});
    setSaved({...item, ...result});
    list.reload();
  };
  const deleteQuestion = async (item: EvalQuestion) => {
    await api.deleteQuestion(orgId, item.id);
    closeDrawer();
    list.reload();
    toast.success('Question deleted');
  };
  const trackJob = (id: string) => {
    setSubmittedJob((previous) => ({id, submission: (previous?.submission ?? 0) + 1}));
    jobs.reload();
  };
  const retry = async (job: api.EvalJob) => {
    setRetrying(true);
    setActionError('');
    try {
      await retryBackgroundJob(orgId, job.id);
      trackJob(job.id);
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setRetrying(false);
    }
  };

  const header = (
    <PageHeader
      title="Questions"
      description="Generate or write test questions, then approve the ones you trust. Only approved questions are run."
      actions={
        <>
          <GuideSheet key={locked ? 'locked' : 'ready'} disabled={locked} />
          <Button variant="outline" disabled={locked} onClick={() => setAdding(true)}>
            <Plus aria-hidden />
            Add question
          </Button>
          <Button variant="outline" disabled={locked} onClick={() => setRunOpen(true)}>
            <Play aria-hidden />
            Run evaluation
          </Button>
          <Button disabled={locked} onClick={() => setWizardOpen(true)}>
            <Sparkles aria-hidden />
            Generate questions
          </Button>
        </>
      }
    />
  );

  const wizard = (
    <GenerateWizard
      open={wizardOpen && (!locked || starting)}
      documents={ingested}
      defaultDocumentId={defaultDocumentId}
      defaults={defaults.data}
      savedChunking={chat}
      onClose={() => { if (!starting) setWizardOpen(false); }}
      onGenerate={async ({documentId, count, model}) => {
        setStarting(true);
        setActionError('');
        try {
          const {job_id} = await api.generateDataset(orgId, documentId, count, model);
          setWizardOpen(false);
          trackJob(job_id);
        } finally {
          setStarting(false);
        }
      }}
    />
  );

  const content = (
    <>
      {actionError ? <Alert tone="danger">{actionError}</Alert> : null}
      <JobBanner jobs={failedJobs} retrying={retrying} onRetry={(job) => void retry(job)} />

      {list.error ? (
        <Alert
          tone="danger"
          title="Could not load the questions"
          action={
            <Button size="sm" variant="outline" onClick={list.reload}>
              Try again
            </Button>
          }
        >
          {list.error}
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="gap-y-2 py-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <Input className="h-7 w-full sm:w-56" leading={<Search aria-hidden />} value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search questions" aria-label="Search questions" type="search" />
            <Select
              className="h-7 w-auto min-w-40 max-w-56 text-xs"
              aria-label="Document"
              value={filters.documentId || ALL}
              onValueChange={(id) => change({document: id === ALL ? undefined : id, rows: undefined})}
              options={[{value: ALL, label: 'All documents'}, ...(data?.documents ?? []).map((d) => ({value: d.document_id, label: d.document_name ?? 'Deleted document', detail: String(d.total)}))]}
            />
          </div>
          <Segmented<StatusChoice>
            size="sm"
            aria-label="Status"
            value={statusChoice}
            onValueChange={(status) => change({status: status === ALL ? undefined : status, rows: undefined})}
            options={[
              {value: ALL, label: <>All <span className="tabular-nums text-muted">{everything}</span></>},
              {value: 'pending', label: <>To review <span className="tabular-nums text-muted">{counts.pending}</span></>},
              {value: 'approved', label: <>Approved <span className="tabular-nums text-muted">{counts.approved}</span></>},
              {value: 'rejected', label: <>Rejected <span className="tabular-nums text-muted">{counts.rejected}</span></>},
            ]}
          />
        </CardHeader>

        {list.loading ? (
          <div className="space-y-px p-2" role="status" aria-label="Loading questions">
            {Array.from({length: 5}, (_, index) => (
              <Skeleton key={index} className="h-9" />
            ))}
          </div>
        ) : null}

        {data && items.length > 0 ? (
          <>
            <QuestionsTable items={items} selectedId={questionId} stale={list.stale} onOpen={(item) => change({question: item.id}, false)} />
            <CardFooter className="justify-between text-xs text-muted">
              <span aria-live="polite" className="tabular-nums">
                Showing {items.length} of {pluralize(data.total, 'question')}
              </span>
              {items.length < data.total && filters.limit < MAX_ROWS ? (
                <Button variant="outline" size="sm" loading={list.stale} onClick={() => change({rows: String(filters.limit + PAGE_SIZE)})}>
                  Show more
                </Button>
              ) : null}
            </CardFooter>
          </>
        ) : null}

        {data && items.length === 0 ? (
          filtered ? (
            <EmptyState icon={<Search aria-hidden />} title="No questions match" description="Try a different search, document or status.">
              <Button variant="outline" onClick={() => {
                setSearch('');
                setParams(withParams(params, {document: undefined, status: undefined, search: undefined, rows: undefined}), {replace: true});
              }}>
                Clear filters
              </Button>
            </EmptyState>
          ) : (
            <EmptyState icon={<ListChecks aria-hidden />} title="No questions yet" description="Generate questions from a document or write your own. Approve the questions you want to test before running an evaluation." />
          )
        ) : null}
      </Card>

      <QuestionDrawer item={open} onSave={saveQuestion} onDelete={deleteQuestion} onClose={closeDrawer} />
      <NewQuestionDrawer
        open={adding}
        documents={ingested}
        defaultDocumentId={defaultDocumentId}
        onClose={() => setAdding(false)}
        onSave={async (documentId, body) => {
          await api.addQuestion(orgId, documentId, body);
          toast.success('Question added');
          setAdding(false);
          list.reload();
        }}
      />
      <RunDialog
        open={runOpen}
        documents={data?.documents ?? []}
        defaultDocumentId={filters.documentId}
        answerModel={chat?.effectiveChatModel}
        judgeModel={defaults.data?.judge_model}
        onClose={() => setRunOpen(false)}
        onRun={async (documentId, scope, target) => {
          const started = await api.startRun(orgId, {documentId}, scope, target);
          jobs.reload();
          toast.success('Evaluation started');
          void navigate(`/evaluations/reports/${started.run_id}`);
        }}
      />
    </>
  );

  return (
    <ScrollPage>
      {header}
      {locked ? (
        <div role="status" className="flex items-center justify-center gap-2 rounded-lg border border-border bg-surface px-4 py-16 text-sm text-muted">
          <LoaderCircle className="size-4 text-muted motion-safe:animate-spin" aria-hidden />
          {generating ? 'Generating questions…' : 'Checking question generation…'}
        </div>
      ) : (
        content
      )}
      {wizard}
    </ScrollPage>
  );
}
