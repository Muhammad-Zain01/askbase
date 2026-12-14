import {useState} from 'react';
import {Link, useNavigate, useSearchParams} from 'react-router';
import {ArrowLeft, RotateCw, Trash2} from 'lucide-react';
import {useDocuments} from '@/features/documents/documents-context';
import {CompareSection} from '@/features/evaluations/compare-section';
import {DeleteEvaluationDialog} from '@/features/evaluations/delete-evaluation-dialog';
import {GuideSheet} from '@/features/evaluations/guide-sheet';
import {JobBanner} from '@/features/evaluations/job-banner';
import {useJobs} from '@/features/jobs/jobs-context';
import {MetricBreakdown} from '@/features/evaluations/metric-breakdown';
import {behaviorChecks, filterResults, isRunActive, resultOutcome, type ResultFilter} from '@/features/evaluations/report';
import {ResultDrawer} from '@/features/evaluations/result-drawer';
import {ResultsTable} from '@/features/evaluations/results-table';
import {RunConditions, RunConditionsStrip} from '@/features/evaluations/run-conditions';
import {diagnose, summarizeRun} from '@/features/evaluations/scores';
import {ScoreSummary} from '@/features/evaluations/score-summary';
import {RUN_STATUS} from '@/features/evaluations/status';
import {useResults, useRuns, useRunDetail} from '@/features/evaluations/use-evaluation-data';
import {withParams} from '@/features/evaluations/url-state';
import {errorMessage} from '@/lib/api/http';
import * as api from '@/lib/api/evaluations';
import {isEvaluationJob, retryBackgroundJob} from '@/lib/api/jobs';
import {formatDateTime, pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardContent} from '@/ui/card';
import {buttonVariants} from '@/ui/button-variants';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {TabPanel, Tabs} from '@/ui/tabs';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {useOrgId} from '@/features/organizations/organization-context';

export function EvaluationReportPage({runId}: {runId: string}) {
  const orgId = useOrgId();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const questionId = params.get('question') ?? '';
  const {documents} = useDocuments();
  const run = useRunDetail(runId);
  const results = useResults(runId, run.data);
  const jobs = useJobs();
  const allRuns = useRuns('');
  const [baselineId, setBaselineId] = useState('');
  const baselineRun = useRunDetail(baselineId);
  const baselineResults = useResults(baselineId, baselineRun.data);
  const [filter, setFilter] = useState<ResultFilter>('all');
  const [tab, setTab] = useState<'questions' | 'metrics' | 'compare' | 'details'>('questions');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');

  const data = run.data;
  const all = results.data ?? [];
  const attention = all.filter((result) => resultOutcome(result) !== 'ok').length;
  const visible = filterResults(all, filter);
  const open = all.find((result) => result.case_id === questionId) ?? null;
  const documentName = (documents ?? []).find((d) => d.id === data?.document_id)?.filename ?? 'Deleted document';
  const compared = baselineId && baselineRun.data && baselineResults.data ? baselineRun.data : undefined;
  const behavior = behaviorChecks(all);

  const runAgain = async () => {
    if (!data) return;
    setBusy(true);
    setError('');
    try {
      const started = await api.startRun(orgId, {documentId: data.document_id}, data.scope, data.config.target);
      jobs.reload();
      toast.success('Evaluation started');
      void navigate(`/evaluations/reports/${started.run_id}`);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };
  const retryJob = async (job: api.EvalJob) => {
    setBusy(true);
    setError('');
    try {
      await retryBackgroundJob(orgId, job.id);
      jobs.reload();
      run.reload();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (run.error && !data) {
    return (
      <ScrollPage>
        <Alert tone="danger" title="Could not open this report" action={<Link to="/evaluations/reports" className={buttonVariants({variant: 'outline', size: 'sm'})}>All reports</Link>}>
          {run.error}
        </Alert>
      </ScrollPage>
    );
  }

  const scores = data ? summarizeRun(data.summary.metrics) : undefined;
  const comparedScores = compared ? summarizeRun(compared.summary.metrics) : undefined;
  const status = data ? RUN_STATUS[data.status] : undefined;
  const errors = data?.summary.errors ?? 0;

  return (
    <ScrollPage>
      <Link to="/evaluations/reports" className={`${buttonVariants({variant: 'ghost', size: 'sm'})} -mb-3 -ml-2 w-fit`}>
        <ArrowLeft aria-hidden />
        Reports
      </Link>
      <PageHeader
        title={data ? documentName : 'Report'}
        description={
          data ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {status ? (
                <Badge tone={status.tone} dot>
                  {status.label}
                </Badge>
              ) : null}
              <span className="font-mono text-xs">{data.id.slice(0, 8)}</span>
              <span className="tabular-nums">{formatDateTime(data.created_at)}</span>
              <span className="tabular-nums">{data.summary.total !== undefined ? pluralize(data.summary.total, 'question') : (data.cases ? pluralize(data.cases.length, 'question') : '')}</span>
            </span>
          ) : undefined
        }
        actions={
          <>
            <GuideSheet />
            <Button variant="outline" onClick={() => void runAgain()} loading={busy} disabled={!data || isRunActive(data)} title="Runs this document’s approved questions again as a new report">
              <RotateCw aria-hidden />
              Run again
            </Button>
            {data && !isRunActive(data) ? (
              <Button variant="ghost" size="icon" className="hover:text-danger" aria-label="Delete report" title="Delete report" disabled={busy} onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden />
              </Button>
            ) : null}
          </>
        }
      />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {run.loading || !data || !scores ? (
        <div className="space-y-3" role="status" aria-label="Loading report">
          <Skeleton className="h-20" />
          <Skeleton className="h-56" />
        </div>
      ) : (
        <>
          <JobBanner jobs={(jobs.data ?? []).filter(isEvaluationJob).filter((job) => job.target_id === runId && job.status !== 'completed')} retrying={busy} onRetry={(job) => void retryJob(job)} />

          {errors > 0 ? (
            <Alert tone="warning" title={`${errors} ${errors === 1 ? 'question' : 'questions'} had errors`}>
              Scores leave these out. Open the marked questions to see what failed, then run again.
            </Alert>
          ) : null}

          <RunConditionsStrip run={data} />

          <ScoreSummary scores={scores} baseline={comparedScores} judgeModel={data.config.judge_model} active={isRunActive(data)} />

          {!isRunActive(data) ? (
            <Alert title="What this means">
              {diagnose(scores).map((sentence) => (
                <p key={sentence}>{sentence}</p>
              ))}
            </Alert>
          ) : null}

          <Tabs
            id="report"
            aria-label="Report sections"
            value={tab}
            onValueChange={setTab}
            items={[
              {value: 'questions', label: 'Questions', count: all.length},
              {value: 'metrics', label: 'Metrics'},
              {value: 'compare', label: 'Compare'},
              {value: 'details', label: 'Run details'},
            ]}
          />

          <TabPanel id="report" value={tab}>
            {tab === 'questions' ? (
              <>
                {all.length > 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Segmented<ResultFilter>
                      size="sm"
                      aria-label="Show results"
                      value={filter}
                      onValueChange={setFilter}
                      options={[
                        {value: 'all', label: `All (${all.length})`},
                        {value: 'attention', label: `Needs attention (${attention})`},
                      ]}
                    />
                    <span className="text-xs tabular-nums text-muted">{pluralize(visible.length, 'question')} shown</span>
                  </div>
                ) : null}
                {results.error ? <Alert tone="danger">Could not load the results: {results.error}</Alert> : null}
                {results.loading ? <Skeleton className="h-24" /> : null}
                {!results.loading && !all.length && !results.error ? (
                  <p className="text-sm text-muted" role="status">
                    {isRunActive(data) ? 'Results appear here as each question is finished.' : 'This report has no saved question results.'}
                  </p>
                ) : null}
                {all.length > 0 && !visible.length ? <p className="py-4 text-center text-sm text-muted">Every question did well. Nothing needs attention.</p> : null}
                {visible.length ? <ResultsTable results={visible} baseline={compared ? baselineResults.data : undefined} selectedId={questionId} onOpen={(result) => setParams(withParams(params, {question: result.case_id}))} /> : null}
              </>
            ) : null}
            {tab === 'metrics' ? <MetricBreakdown run={data} baseline={compared} behavior={behavior} /> : null}
            {tab === 'compare' ? (
              <CompareSection
                run={data}
                candidates={allRuns.data ?? []}
                baselineId={baselineId}
                onBaseline={setBaselineId}
                baseline={{run: baselineRun.data, loading: baselineRun.loading || baselineResults.loading, error: baselineRun.error ?? baselineResults.error}}
              />
            ) : null}
            {tab === 'details' ? (
              <>
                <RunConditions run={data} results={all} documentName={documentName} />
                <Card>
                  <details>
                    <summary className="focus-ring cursor-pointer rounded-sm px-(--pad) py-2.5 text-xs text-muted">Saved settings (raw)</summary>
                    <CardContent className="border-t border-border">
                      <pre className="overflow-x-auto font-mono text-xs">{JSON.stringify(data.config, null, 2)}</pre>
                    </CardContent>
                  </details>
                </Card>
              </>
            ) : null}
          </TabPanel>
        </>
      )}

      <ResultDrawer result={open} onClose={() => setParams(withParams(params, {question: undefined}), {replace: true})} />
      {data && confirmDelete ? (
        <DeleteEvaluationDialog
          kind="report"
          label={`${documentName} · ${formatDateTime(data.created_at)}`}
          onDelete={async () => {
            await api.deleteReport(orgId, runId);
            jobs.reload();
            toast.success('Report deleted');
            void navigate('/evaluations/reports', {replace: true});
          }}
          onClose={() => setConfirmDelete(false)}
        />
      ) : null}
    </ScrollPage>
  );
}
