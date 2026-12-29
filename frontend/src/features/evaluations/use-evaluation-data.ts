// The evaluation data each screen needs. A hook polls only while something it shows is still in progress.
import {useOrgId} from '@/features/organizations/organization-context';
import * as api from '@/lib/api/evaluations';
import {useResource} from '@/lib/use-resource';
import {isJobActive} from './jobs';

const POLL_MS = 3000;

/** Reads the list again after each document a generation finishes. The old rows stay on screen while it loads. */
export function useQuestions(filters: api.QuestionFilters, generation?: api.EvaluationJob) {
  const orgId = useOrgId();
  const progress = generation ? `${generation.id}:${generation.completed}:${generation.status}` : '';
  return useResource(`questions:${JSON.stringify(filters)}:${progress}`, (signal) => api.listQuestions(orgId, filters, signal), undefined, {keepPrevious: true});
}

export function useRuns() {
  const orgId = useOrgId();
  return useResource('runs', (signal) => api.listRuns(orgId, signal), (runs) => (runs?.some(isJobActive) ? POLL_MS : null));
}

export function useRun(runId: string) {
  const orgId = useOrgId();
  return useResource(`run:${runId}`, (signal) => api.getRun(orgId, runId, signal), (run) => (run && isJobActive(run) ? POLL_MS : null));
}

/** The status is part of the key, so the last answers are read once more when the run ends. */
export function useResults(runId: string, status: api.Run['status'] | undefined) {
  const orgId = useOrgId();
  return useResource(status ? `results:${runId}:${status}` : null, (signal) => api.listResults(orgId, runId, signal),
    () => (status && isJobActive({status}) ? POLL_MS : null), {keepPrevious: true});
}

export function useResult(runId: string, questionId: string) {
  const orgId = useOrgId();
  return useResource(`result:${runId}:${questionId}`, (signal) => api.getResult(orgId, runId, questionId, signal));
}

export function useEvaluationModel() {
  const orgId = useOrgId();
  return useResource('evaluation-model', (signal) => api.getEvaluationModel(orgId, signal));
}

/** What tests do with every tool, or with the tools of one target. */
export function useToolSettings(target?: string) {
  const orgId = useOrgId();
  return useResource(`evaluation-tools:${target ?? ''}`, (signal) => api.listToolSettings(orgId, target, signal));
}
