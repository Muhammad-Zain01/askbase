// When two reports can be compared, and what changed between them.
import type {EvalResult, EvalRun} from '@/lib/api/evaluations';
import {metricState} from './metrics';
import {describeIndex} from './report';

/** Settings that decide how answers are graded. If they differ, a score difference may just be a different judge. */
const GRADING: {key: 'judge_model' | 'judge_max_tokens' | 'metrics' | 'ragas_version' | 'timeout' | 'retries'; label: string}[] = [
  {key: 'judge_model', label: 'judge model'},
  {key: 'judge_max_tokens', label: 'judge output limit'},
  {key: 'metrics', label: 'selected metrics'},
  {key: 'ragas_version', label: 'Ragas version'},
  {key: 'timeout', label: 'request timeout'},
  {key: 'retries', label: 'request retries'},
];

/**
 * Whether two runs asked the same questions. The fingerprint (a hash of the approved questions, expected answers and
 * quotes) decides it: it stays the same when an unapproved question is edited, and it does not care which question
 * set each question came from. Runs saved before fingerprints existed fall back to the same set and revision.
 */
export function sameQuestions(a: EvalRun, b: EvalRun): boolean {
  const [x, y] = [a.config.dataset_fingerprint, b.config.dataset_fingerprint];
  if (x && y) return x === y;
  return a.dataset_id === b.dataset_id && a.revision === b.revision;
}

/** Every reason these two runs cannot be compared fairly. An empty list means they can. */
export function incompatibilities(run: EvalRun, other: EvalRun): string[] {
  if (run.id === other.id) return ['This is the report you are viewing.'];
  const reasons: string[] = [];
  if (other.status !== 'completed') {
    reasons.push(other.status === 'completed_with_errors' ? 'It finished with errors, so its averages cover fewer questions.' : 'It has not finished successfully.');
  }
  if (run.status !== 'completed') reasons.push('The report you are viewing has not finished cleanly, so its averages cover fewer questions.');
  if (!sameQuestions(run, other)) reasons.push('It asked different questions (the approved questions changed between the runs).');
  if (run.scope !== other.scope) reasons.push('It searched a different scope (whole library versus one document).');
  const grading = GRADING.filter(({key}) => JSON.stringify(run.config[key]) !== JSON.stringify(other.config[key])).map(({label}) => label);
  if (grading.length) reasons.push(`It was graded differently (${grading.join(', ')}).`);
  return reasons;
}

export const canCompare = (run: EvalRun, other: EvalRun) => incompatibilities(run, other).length === 0;

export interface Difference {
  label: string;
  current: string;
  baseline: string;
}

const text = (value: string | number | undefined | null) => (value === undefined || value === null ? 'Not recorded' : String(value));

/**
 * What differs between two comparable runs: the things that are meant to change in an experiment (the answering
 * model, the index) and the retrieval settings. Compatible runs share their questions and grading by definition.
 */
export function differences(run: EvalRun, baseline: EvalRun): Difference[] {
  const index = (r: EvalRun) => {
    const info = describeIndex(r);
    if (!info) return 'Not recorded';
    return [...info.actual, ...(info.unknown ? ['unknown (indexed before settings were recorded)'] : [])].join('; ') || 'Not recorded';
  };
  const rows: Difference[] = [
    {label: 'Answer model', current: text(run.config.rag?.effective_chat_model), baseline: text(baseline.config.rag?.effective_chat_model)},
    {label: 'Index chunking', current: index(run), baseline: index(baseline)},
    {label: 'Passages retrieved (top-k)', current: text(run.config.top_k), baseline: text(baseline.config.top_k)},
    {label: 'Embedding model', current: text(run.config.embedding_model), baseline: text(baseline.config.embedding_model)},
    {label: 'Answer prompt', current: run.config.prompt_hash?.slice(0, 8) ?? 'Not recorded', baseline: baseline.config.prompt_hash?.slice(0, 8) ?? 'Not recorded'},
  ];
  return rows.filter((row) => row.current !== row.baseline);
}

/** Judge scores vary a little even for identical work, so tiny changes are not worth reading into. */
export const NOISE = 0.05;

export type Trend = 'better' | 'worse' | 'same' | 'unknown';

export const TREND_LABEL: Record<Trend, string> = {better: 'Better', worse: 'Worse', same: 'No real change', unknown: 'Not comparable'};

export function trend(current: number | null, baseline: number | null): Trend {
  if (current === null || baseline === null) return 'unknown';
  const change = current - baseline;
  return Math.abs(change) <= NOISE ? 'same' : change > 0 ? 'better' : 'worse';
}

export function delta(current: number | null, baseline: number | null): number | null {
  return current === null || baseline === null ? null : current - baseline;
}

export interface QuestionComparison {
  caseId: string;
  question: string;
  metrics: Record<string, {current: number | null; baseline: number | null; trend: Trend}>;
}

const scoreOf = (result: EvalResult | undefined, name: string): number | null => {
  const metric = result?.data.metrics?.[name];
  if (!metric) return null;
  const state = metricState(metric);
  return state.kind === 'scored' ? state.value : null;
};

/** Question by question, in the order of the current run. Both runs asked the same questions, so rows match by case id. */
export function compareQuestions(current: EvalResult[], baseline: EvalResult[], metrics: string[]): QuestionComparison[] {
  const before = new Map(baseline.map((result) => [result.case_id, result]));
  return current.map((result) => ({
    caseId: result.case_id,
    question: result.data.case.question,
    metrics: Object.fromEntries(
      metrics.map((name) => {
        const [now, then] = [scoreOf(result, name), scoreOf(before.get(result.case_id), name)];
        return [name, {current: now, baseline: then, trend: trend(now, then)}];
      }),
    ),
  }));
}
