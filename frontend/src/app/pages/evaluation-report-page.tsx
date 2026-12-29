import {useState} from 'react';
import {Link, useSearchParams} from 'react-router';
import {Check, CircleHelp, TrendingDown, TrendingUp, X} from 'lucide-react';
import {compareResults, earlierRuns, lastOfSame, type Change} from '@/features/evaluations/compare';
import {JobBanner} from '@/features/evaluations/job-banner';
import {isJobActive} from '@/features/evaluations/jobs';
import {RUN_STATUS} from '@/features/evaluations/labels';
import {failedFirst, filterOptions, filterResults, nothingFailed, type ResultFilter} from '@/features/evaluations/report-filter';
import {ResultDrawer} from '@/features/evaluations/result-drawer';
import {ResultsTable} from '@/features/evaluations/results-table';
import {withParams} from '@/features/evaluations/url-state';
import {useResults, useRun, useRuns} from '@/features/evaluations/use-evaluation-data';
import {useJobs} from '@/features/jobs/jobs-context';
import {modelName} from '@/features/settings/chat-models';
import {targetLabel} from '@/features/versions/target';
import type {Run} from '@/lib/api/evaluations';
import {isEvaluationJob} from '@/lib/api/jobs';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {buttonVariants} from '@/ui/button-variants';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {FactGrid, FactTile, Tile, TileTable, TileToolbar} from '@/ui/tile';
import {BackLink} from '../shell/back-link';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const sameJudge = (one: Run, other: Run) => one.judge.provider === other.judge.provider && one.judge.model === other.judge.model;

function Facts({run, changes}: {run: Run; /** Missing when there is no earlier run. */ changes?: Change[]}) {
  return (
    <FactGrid>
      <FactTile lead icon={<Check />} label="Passed">{run.passed} of {run.total}</FactTile>
      <FactTile icon={<X />} label="Failed">{run.failed}</FactTile>
      {run.not_graded ? <FactTile icon={<CircleHelp />} label="Not graded">{run.not_graded}</FactTile> : null}
      {changes ? (
        <>
          <FactTile icon={<TrendingDown />} label="Broke">{changes.filter((change) => change === 'broke').length}</FactTile>
          <FactTile icon={<TrendingUp />} label="Fixed">{changes.filter((change) => change === 'fixed').length}</FactTile>
        </>
      ) : null}
    </FactGrid>
  );
}

export function EvaluationReportPage({runId}: {runId: string}) {
  const [params, setParams] = useSearchParams();
  const questionId = params.get('question') ?? '';
  const run = useRun(runId);
  const results = useResults(runId, run.data?.status);
  const runs = useRuns();
  const jobs = useJobs();
  const job = (jobs.data ?? []).filter(isEvaluationJob).find((item) => item.target_id === runId);
  // Finished, unless a service outage left questions open.
  const open = run.data && (run.data.status !== 'completed' ? job?.status !== 'completed' : job?.status === 'completed' && run.data.ask_again > 0);
  const [filter, setFilter] = useState<ResultFilter>('all');
  const [chosen, setChosen] = useState('');
  const comparable = run.data && !isJobActive(run.data) ? earlierRuns(runs.data ?? [], run.data) : [];
  const earlier = comparable.find((item) => item.id === chosen) ?? (run.data && lastOfSame(comparable, run.data));
  const before = useResults(earlier?.id ?? '', earlier?.status);
  const all = failedFirst(results.data ?? []);
  const changes = compareResults(all, before.data ?? []);
  const options = filterOptions(all);
  // A reason disappears when its last question passes.
  const active = options.some((option) => option.value === filter) ? filter : 'all';
  const shown = filterResults(all, active);

  return (
    <ScrollPage>
      <BackLink to="/evaluations/reports">Reports</BackLink>
      <PageHeader
        title={run.data ? targetLabel(run.data.target) : 'Report'}
        description={run.data ? (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Badge tone={RUN_STATUS[run.data.status].tone} dot>{RUN_STATUS[run.data.status].label}</Badge>
            <span className="tabular-nums">{formatDateTime(run.data.created_at)}</span>
            <span>Checked by {modelName(run.data.judge.model)}</span>
          </span>
        ) : undefined}
      />
      {run.loading ? <Skeleton className="h-64 rounded-xl" role="status" aria-label="Loading report" /> : null}
      {run.error ? (
        <Alert tone="danger" title="Could not load this report" action={<Link to="/evaluations/reports" className={buttonVariants({variant: 'outline', size: 'sm'})}>All reports</Link>}>
          {run.error}
        </Alert>
      ) : null}
      {job && open ? <JobBanner job={job} askAgain={run.data?.ask_again} onRetried={run.reload} /> : null}
      {run.data ? <Facts run={run.data} changes={earlier && before.data ? [...changes.values()] : undefined} /> : null}
      {run.data && earlier && !sameJudge(run.data, earlier) ? (
        <Alert tone="info">The earlier run was checked by {modelName(earlier.judge.model)}. Some changes can come from that.</Alert>
      ) : null}
      {before.error ? <Alert tone="danger" title="Could not load the earlier run">{before.error}</Alert> : null}
      {results.error ? <Alert tone="danger" title="Could not load the results">{results.error}</Alert> : null}
      {all.length ? (
        <Tile>
          <TileToolbar>
            <Segmented<ResultFilter> aria-label="Show results" value={active} onValueChange={setFilter} options={options} />
            {comparable.length ? (
              <Select pill aria-label="Compared with" prefix="vs" placeholder="Choose a report" value={earlier?.id ?? ''} onValueChange={setChosen}
                options={comparable.map((item) => ({value: item.id, label: `${targetLabel(item.target)} · ${formatDateTime(item.created_at)}`}))} />
            ) : null}
          </TileToolbar>
          {shown.length ? (
            <TileTable><ResultsTable results={shown} changes={changes} selectedId={questionId} onOpen={(result) => setParams(withParams(params, {question: result.question_id}))} /></TileTable>
          ) : <EmptyState icon={<Check aria-hidden />} title={nothingFailed(all)} />}
        </Tile>
      ) : null}
      {questionId ? <ResultDrawer key={questionId} runId={runId} questionId={questionId} onClose={() => setParams(withParams(params, {question: undefined}), {replace: true})} /> : null}
    </ScrollPage>
  );
}
