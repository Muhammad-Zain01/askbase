// Turning a saved run and its results into what a report shows.
import type {EvalResult, EvalRun, Evidence, RetrievedPassage} from '@/lib/api/evaluations';
import {metricState} from './metrics';

export const isRunActive = (run: Pick<EvalRun, 'status'>) => run.status === 'queued' || run.status === 'running';

const chunkLabel = (size: number | null | undefined, overlap: number | null | undefined) => `${size} characters, ${overlap} overlap`;

export interface IndexDescription {
  /** How the document was really indexed, one entry per distinct setting. */
  actual: string[];
  /** True when some of its chunks were indexed before chunk settings were recorded. */
  unknown: boolean;
  /** The chunk settings that were saved when the run was queued (what the next upload would use). */
  saved: string | null;
  /** True when the real chunking differs from the saved setting, so the saved setting was not what was tested. */
  mismatch: boolean;
}

/**
 * The chunk settings of the tested document as indexed (read from the chunks the run searched), next to the saved
 * setting. Saving a new chunk size changes nothing until the document is uploaded again, so these can differ.
 * Returns null for a run loaded without its corpus (a list entry).
 */
export function describeIndex(run: EvalRun): IndexDescription | null {
  if (!run.corpus) return null;
  const own = run.corpus.filter((entry) => entry.document_id === run.document_id);
  const actual = [...new Set(own.filter((e) => e.chunk_size !== null).map((e) => chunkLabel(e.chunk_size, e.chunk_overlap)))];
  const unknown = own.some((e) => e.chunk_size === null);
  const rag = run.config.rag;
  const saved = rag?.chunk_size !== undefined ? chunkLabel(rag.chunk_size, rag.chunk_overlap) : null;
  return {actual, unknown, saved, mismatch: saved !== null && actual.some((label) => label !== saved)};
}

export type ResultOutcome = 'error' | 'weak' | 'ok';

/** error: something failed and nothing was measured. weak: a score came out below 0.5. Otherwise ok. */
export function resultOutcome(result: EvalResult): ResultOutcome {
  const metrics = Object.values(result.data.metrics ?? {});
  if (result.status === 'error' || result.data.error || metrics.some((m) => m.status === 'error')) return 'error';
  if (metrics.some((m) => m.status === 'scored' && m.value !== null && m.value < 0.5)) return 'weak';
  return 'ok';
}

export type ResultFilter = 'all' | 'attention';
export const filterResults = (results: EvalResult[], filter: ResultFilter) => (filter === 'all' ? results : results.filter((r) => resultOutcome(r) !== 'ok'));

/** How many greeting and out-of-scope tests behaved as expected. */
export function behaviorChecks(results: EvalResult[]): {total: number; passed: number} {
  let total = 0;
  let passed = 0;
  for (const result of results) {
    const metric = result.data.metrics?.expected_behavior;
    if (!metric) continue;
    const state = metricState(metric);
    if (state.kind !== 'scored') continue;
    total += 1;
    if (state.value === 1) passed += 1;
  }
  return {total, passed};
}

export type EvidenceRetrieval = {status: 'none'} | {status: 'found' | 'partial' | 'missed'; items: {quote: string; foundIn: RetrievedPassage | null}[]};

/**
 * Did retrieval bring back the passages the question was written from? This is the quickest way to tell a retrieval
 * problem from an answering problem. A quote that spans two chunks can look missed, so it is a hint, not a verdict.
 */
export function evidenceRetrieval(evidence: Evidence[], retrieved: RetrievedPassage[]): EvidenceRetrieval {
  const quotes = evidence.map((e) => e.text.trim()).filter(Boolean);
  if (!quotes.length) return {status: 'none'};
  const items = quotes.map((quote) => ({quote, foundIn: retrieved.find((p) => p.text.includes(quote)) ?? null}));
  const found = items.filter((item) => item.foundIn).length;
  return {status: found === items.length ? 'found' : found === 0 ? 'missed' : 'partial', items};
}

export interface RunTotals {
  answerMs: number;
  judgeMs: number;
  /** Null when the provider reported no token counts. */
  answerTokens: number | null;
  judgeTokens: number | null;
}

const tokens = (usage: Record<string, unknown> | null | undefined) => (typeof usage?.total_tokens === 'number' ? usage.total_tokens : null);

/** Time and token usage added up over a run. Embedding calls are not included. */
export function runTotals(results: EvalResult[]): RunTotals {
  const totals: RunTotals = {answerMs: 0, judgeMs: 0, answerTokens: null, judgeTokens: null};
  for (const result of results) {
    totals.answerMs += result.data.execution?.latency_ms ?? 0;
    totals.judgeMs += result.data.judge_latency_ms ?? 0;
    const answer = tokens(result.data.execution?.usage);
    if (answer !== null) totals.answerTokens = (totals.answerTokens ?? 0) + answer;
    const judge = tokens(result.data.judge_usage);
    if (judge !== null) totals.judgeTokens = (totals.judgeTokens ?? 0) + judge;
  }
  return totals;
}

export const RUN_STATUS_LABEL: Record<EvalRun['status'], string> = {
  queued: 'Queued',
  running: 'Running',
  completed: 'Completed',
  completed_with_errors: 'Completed with errors',
  failed: 'Failed',
};
