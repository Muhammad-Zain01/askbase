import {useEffect, useRef, useState} from 'react';
import {useNavigate, useSearchParams} from 'react-router';
import {ListChecks, Play, Plus, Search, Sparkles} from 'lucide-react';
import {GenerateDrawer} from '@/features/evaluations/generate-drawer';
import {JobBanner} from '@/features/evaluations/job-banner';
import {QuestionDrawer} from '@/features/evaluations/question-drawer';
import {QuestionsTable} from '@/features/evaluations/questions-table';
import {RunDialog} from '@/features/evaluations/run-dialog';
import {parseQuestionFilters, withParams} from '@/features/evaluations/url-state';
import {useQuestions} from '@/features/evaluations/use-evaluation-data';
import {useJobs} from '@/features/jobs/jobs-context';
import {useOrgId} from '@/features/organizations/organization-context';
import * as api from '@/lib/api/evaluations';
import {isEvaluationJob} from '@/lib/api/jobs';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {EmptyState} from '@/ui/empty-state';
import {SearchInput} from '@/ui/search-input';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {Tile, TileTable, TileToolbar} from '@/ui/tile';
import {toast} from '@/ui/toast';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

const ALL = 'all';

export function EvaluationQuestionsPage() {
  const orgId = useOrgId();
  const navigate = useNavigate();
  const jobs = useJobs();
  const [params, setParams] = useSearchParams();
  const filters = parseQuestionFilters(params);
  const questionId = params.get('question') ?? '';
  // The latest generation. Jobs come newest first within each state, and an active one comes first.
  const generation = jobs.data?.filter(isEvaluationJob).find((job) => job.kind === 'generate');
  const list = useQuestions(filters, generation);
  const [search, setSearch] = useState(filters.search);
  const [adding, setAdding] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [running, setRunning] = useState(false);

  const change = (patch: Record<string, string | undefined>, replace = true) => setParams(withParams(params, patch), {replace});
  const timer = useRef<number>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onSearch = (value: string) => {
    setSearch(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => change({search: value.trim() || undefined}), 300);
  };

  const items = list.data?.items ?? [];
  const counts = list.data?.counts ?? {pending: 0, approved: 0};
  const everything = counts.pending + counts.approved;
  const open = items.find((item) => item.id === questionId) ?? null;

  const closeDrawer = () => {
    setAdding(false);
    if (questionId) change({question: undefined}, false);
  };
  const save = async (body: api.QuestionInput) => {
    await (open ? api.saveQuestion(orgId, open.id, body) : api.addQuestion(orgId, body));
    toast.success(body.status === 'approved' ? 'Question approved' : 'Question saved');
    closeDrawer();
    list.reload();
  };
  const remove = async (question: api.Question) => {
    await api.deleteQuestion(orgId, question.id);
    toast.success('Question deleted');
    closeDrawer();
    list.reload();
  };
  const generate = async (documentIds: string[], count: number) => {
    await api.generateQuestions(orgId, documentIds, count);
    setGenerating(false);
    jobs.reload();
  };
  const run = async (target: string) => {
    const started = await api.startRun(orgId, target);
    jobs.reload();
    void navigate(`/evaluations/reports/${started.run_id}`);
  };

  return (
    <ScrollPage>
      <PageHeader
        title="Questions"
        info="Test questions with a good answer. An evaluation asks every approved question and checks the replies."
        actions={
          <>
            <Button variant="outline" onClick={() => setGenerating(true)}><Sparkles aria-hidden />Generate questions</Button>
            <Button variant="outline" onClick={() => setAdding(true)}><Plus aria-hidden />Add question</Button>
            <Button disabled={!list.data} onClick={() => setRunning(true)}><Play aria-hidden />Run evaluation</Button>
          </>
        }
      />
      {generation && generation.status !== 'completed' ? <JobBanner job={generation} onRetried={jobs.reload} /> : null}
      {list.error ? (
        <Alert tone="danger" title="Could not load the questions" action={<Button size="sm" variant="outline" onClick={list.reload}>Try again</Button>}>
          {list.error}
        </Alert>
      ) : null}
      {list.loading ? <Skeleton className="h-64 rounded-xl" role="status" aria-label="Loading questions" /> : null}
      {list.data ? (
        <Tile>
          {everything ? (
            <TileToolbar>
              <SearchInput label="Search questions" value={search} onChange={onSearch} />
              <Segmented
                aria-label="State"
                className="max-sm:w-full sm:ml-auto"
                value={filters.status || ALL}
                onValueChange={(status) => change({status: status === ALL ? undefined : status})}
                options={[
                  {value: ALL, label: 'All', count: everything},
                  {value: 'pending', label: 'To review', count: counts.pending},
                  {value: 'approved', label: 'Approved', count: counts.approved},
                ]}
              />
            </TileToolbar>
          ) : null}
          {items.length ? (
            <TileTable><QuestionsTable items={items} selectedId={questionId} stale={list.stale} onOpen={(item) => change({question: item.id}, false)} /></TileTable>
          ) : everything ? (
            <EmptyState icon={<Search aria-hidden />} title="No questions match" />
          ) : (
            <EmptyState icon={<ListChecks aria-hidden />} title="No questions yet" description="Generate them from your documents, or write one." />
          )}
        </Tile>
      ) : null}
      {adding || open ? <QuestionDrawer key={open?.id ?? 'new'} question={open} onSave={save} onDelete={remove} onClose={closeDrawer} /> : null}
      {generating ? <GenerateDrawer onGenerate={generate} onClose={() => setGenerating(false)} /> : null}
      {running ? <RunDialog approved={counts.approved} onRun={run} onClose={() => setRunning(false)} /> : null}
    </ScrollPage>
  );
}
