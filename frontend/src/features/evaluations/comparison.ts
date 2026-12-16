// When two reports can be compared, and what changed between them.
import type {EvalResult, EvalRun} from '@/lib/api/evaluations';
import {metricState} from './metrics';
import {targetLabel} from '@/features/releases/target';
import {SEARCH_MODE_LABEL} from '@/features/settings/settings-form';
import {describeIndex} from './report';

/** Settings that decide how answers are graded. If they differ, a score difference may just be a different judge. */
const GRADING: {key: 'provider' | 'ranking' | 'judge_model' | 'judge_max_tokens' | 'metrics' | 'ragas_version' | 'timeout' | 'retries'; label: string}[] = [
  {key: 'provider', label: 'judge provider'},
  {key: 'ranking', label: 'ranking method'},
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
 * set each question came from.
 */
export const sameQuestions = (a: EvalRun, b: EvalRun) => a.config.dataset_fingerprint === b.config.dataset_fingerprint;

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

const shorten = (value: string) => (value.length > 80 ? `${value.slice(0, 80)}…` : value) || 'None';

/**
 * What differs between two comparable runs: what was tested (the draft against a release, or two releases), the
 * answering model and instructions, and the retrieval settings. Compatible runs share their questions and grading by
 * definition.
 */
export function differences(run: EvalRun, baseline: EvalRun): Difference[] {
  const index = (r: EvalRun) => describeIndex(r)?.actual.join('; ') || 'Not recorded';
  const rows: Difference[] = [
    {label: 'Tested', current: targetLabel(run.config.target), baseline: targetLabel(baseline.config.target)},
    {label: 'Answer provider', current: run.config.rag.provider ?? 'Not recorded', baseline: baseline.config.rag.provider ?? 'Not recorded'},
    {label: 'Evidence budget', current: String(run.config.evidence_bytes ?? 'Not recorded'), baseline: String(baseline.config.evidence_bytes ?? 'Not recorded')},
    {label: 'Tool calls', current: String(run.config.max_calls ?? 'Not recorded'), baseline: String(baseline.config.max_calls ?? 'Not recorded')},
    {label: 'Answer model', current: run.config.rag.chat_model, baseline: baseline.config.rag.chat_model},
    {label: 'Instructions', current: shorten(run.config.rag.instructions), baseline: shorten(baseline.config.rag.instructions)},
    {label: 'Index chunking', current: index(run), baseline: index(baseline)},
    {label: 'Search', current: SEARCH_MODE_LABEL[run.config.rag.search_mode], baseline: SEARCH_MODE_LABEL[baseline.config.rag.search_mode]},
    {label: 'Passages retrieved (top-k)', current: String(run.config.rag.top_k), baseline: String(baseline.config.rag.top_k)},
    {label: 'Embedding model', current: run.config.rag.embedding_model, baseline: baseline.config.rag.embedding_model},
    {label: 'Answer prompt', current: run.config.prompt_hash.slice(0, 8), baseline: baseline.config.prompt_hash.slice(0, 8)},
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
