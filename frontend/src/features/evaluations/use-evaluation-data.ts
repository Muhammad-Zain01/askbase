// The evaluation data each screen needs. Every hook polls only while something it shows is still in progress.
import * as api from '@/lib/api/evaluations';
import {useResource} from '@/lib/use-resource';
import {isRunActive} from './report';

const POLL_MS = 3000;
const whileBusy = (busy: boolean) => (busy ? POLL_MS : null);

/** The Questions table. It refreshes by itself while questions are being generated, and keeps the old rows on screen while a new filter loads. */
export const useQuestions = (filters: api.QuestionFilters, generating: boolean, finishedGenerations: string) =>
  // The finished job IDs are part of the key, so the table reloads even when the history limit has been reached.
  useResource(`questions:${JSON.stringify(filters)}:${finishedGenerations}`, (signal) => api.listQuestions(filters, signal), () => whileBusy(generating), {keepPrevious: true});

export const useRuns = (documentId: string) =>
  useResource(`runs:${documentId}`, (signal) => api.listRuns(documentId, signal), (runs) => whileBusy(!!runs?.some(isRunActive)));

/** A question set's own page, which carries the saved document text that quotes are checked against. */
export const useDatasetDetail = (datasetId: string) => useResource(datasetId ? `dataset:${datasetId}` : null, (signal) => api.getDataset(datasetId, signal));

/** The document text a new hand-written question is checked against. */
export const usePassages = (documentId: string) => useResource(documentId ? `passages:${documentId}` : null, (signal) => api.getPassages(documentId, signal));

export const useIndexInfo = (documentId: string) => useResource(documentId ? `index:${documentId}` : null, (signal) => api.getIndexInfo(documentId, signal));

export const useRunDetail = (runId: string) =>
  useResource(runId ? `run:${runId}` : null, (signal) => api.getRun(runId, signal), (run) => whileBusy(!!run && isRunActive(run)));

/**
 * A run's results. They are polled while the run is going, and for as long as the list is shorter than the total the
 * finished run reports, so the last answers are never missed between the final poll and completion.
 */
export const useResults = (runId: string, run: api.EvalRun | undefined) => {
  const expected = run?.summary.total;
  return useResource(runId ? `results:${runId}` : null, (signal) => api.listResults(runId, signal), (results) =>
    whileBusy(!!run && (isRunActive(run) || (expected !== undefined && results?.length !== expected))),
  );
};

export const useEvalSettings = () => useResource('eval-settings', (signal) => api.getEvalSettings(signal));
