// The evaluation data each screen needs. Every hook polls only while something it shows is still in progress.
import {useOrgId} from '@/features/organizations/organization-context';
import * as api from '@/lib/api/evaluations';
import {useResource} from '@/lib/use-resource';
import {isRunActive} from './report';

const POLL_MS = 3000;
const whileBusy = (busy: boolean) => (busy ? POLL_MS : null);

/** The Questions table. It refreshes by itself while questions are being generated, and keeps the old rows on screen while a new filter loads. */
export function useQuestions(filters: api.QuestionFilters, generating: boolean, finishedGenerations: string) {
  const orgId = useOrgId();
  // The finished job IDs are part of the key, so the table reloads even when the history limit has been reached.
  return useResource(`questions:${JSON.stringify(filters)}:${finishedGenerations}`, (signal) => api.listQuestions(orgId, filters, signal), () => whileBusy(generating), {keepPrevious: true});
}

export function useRuns(documentId: string) {
  const orgId = useOrgId();
  return useResource(`runs:${documentId}`, (signal) => api.listRuns(orgId, documentId, signal), (runs) => whileBusy(!!runs?.some(isRunActive)));
}

/** A question set's own page, which carries the saved document text that quotes are checked against. */
export function useDatasetDetail(datasetId: string) {
  const orgId = useOrgId();
  return useResource(datasetId ? `dataset:${datasetId}` : null, (signal) => api.getDataset(orgId, datasetId, signal));
}

/** The document text a new hand-written question is checked against. */
export function usePassages(documentId: string) {
  const orgId = useOrgId();
  return useResource(documentId ? `passages:${documentId}` : null, (signal) => api.getPassages(orgId, documentId, signal));
}

export function useIndexInfo(documentId: string) {
  const orgId = useOrgId();
  return useResource(documentId ? `index:${documentId}` : null, (signal) => api.getIndexInfo(orgId, documentId, signal));
}

export function useRunDetail(runId: string) {
  const orgId = useOrgId();
  return useResource(runId ? `run:${runId}` : null, (signal) => api.getRun(orgId, runId, signal), (run) => whileBusy(!!run && isRunActive(run)));
}

/**
 * A run's results. They are polled while the run is going, and for as long as the list is shorter than the total the
 * finished run reports, so the last answers are never missed between the final poll and completion.
 */
export function useResults(runId: string, run: api.EvalRun | undefined) {
  const orgId = useOrgId();
  const expected = run?.summary.total;
  return useResource(runId ? `results:${runId}` : null, (signal) => api.listResults(orgId, runId, signal), (results) =>
    whileBusy(!!run && (isRunActive(run) || (expected !== undefined && results?.length !== expected))),
  );
}

export function useEvalSettings() {
  const orgId = useOrgId();
  return useResource('eval-settings', (signal) => api.getEvalSettings(orgId, signal));
}
