// What each score means, in plain language. The wording follows how Ragas computes them (checked against Ragas 0.4.4).
import type {MetricResult} from '@/lib/api/evaluations';
import type {BadgeTone} from '@/ui/badge';

export const RANKED_METRICS = ['recall_at_k', 'mrr_at_k', 'ndcg_at_k'] as const;
export type MetricName = 'context_precision' | 'context_recall' | 'faithfulness' | 'factual_correctness' | 'expected_behavior' | typeof RANKED_METRICS[number];

export interface MetricInfo {
  label: string;
  /** The question the score answers. */
  question: string;
  /** What a low score points to. */
  lowMeans: string;
  /** How the judge model arrives at the number. */
  how: string;
  /** Which part of the system a low score is about. */
  about: 'Retrieval' | 'Answer' | 'Behavior';
}

export const METRIC_INFO: Record<MetricName, MetricInfo> = {
  context_precision: {
    label: 'Context precision',
    question: 'Are the useful passages ranked first?',
    lowMeans: 'Retrieval returns passages that do not help, or buries the helpful ones below them.',
    how: 'A judge model checks each retrieved passage, in order, against the reference answer. Useful passages near the top score higher.',
    about: 'Retrieval',
  },
  context_recall: {
    label: 'Context recall',
    question: 'Did retrieval find everything the answer needs?',
    lowMeans: 'The judge marked some expected claims unsupported. Read the verdicts and retrieved passages to see where it found a gap.',
    how: 'A judge model splits the reference answer into statements and checks that each one can be found in the retrieved passages.',
    about: 'Retrieval',
  },
  recall_at_k: {
    label: 'Recall@k',
    question: 'How many of the reviewed relevant passages appeared in the top k results?',
    lowMeans: 'Some reviewed relevant passages did not appear in the top results.',
    how: 'Divide the number of reviewed relevant passages retrieved by the total number of reviewed relevant passages.',
    about: 'Retrieval',
  },
  mrr_at_k: {
    label: 'MRR@k',
    question: 'How early does the first reviewed relevant passage appear?',
    lowMeans: 'The first reviewed relevant passage appears late or is missing.',
    how: 'Each question gets the reciprocal of its first relevant rank within the cutoff, or zero. The report averages these scores.',
    about: 'Retrieval',
  },
  ndcg_at_k: {
    label: 'nDCG@k',
    question: 'How close is the ranking to the ideal order of reviewed passages?',
    lowMeans: 'Relevant passages are missing or ranked lower than less relevant passages.',
    how: 'Compare the ranked, discounted gains with the ideal ranking. Directly relevant passages contribute more than partially relevant passages.',
    about: 'Retrieval',
  },
  faithfulness: {
    label: 'Faithfulness',
    question: 'Is every claim in the answer backed by the retrieved passages?',
    lowMeans: 'The answer contains claims the passages do not support. These may be made up or come from the model’s own memory.',
    how: 'A judge model lists the claims in the answer and checks each against the retrieved passages. The reference answer is not used.',
    about: 'Answer',
  },
  factual_correctness: {
    label: 'Factual correctness',
    question: 'Does the answer state the same facts as the reference answer?',
    lowMeans: 'The answer misses facts from the reference answer, or adds facts that are not in it.',
    how: 'A judge model compares the claims in the answer with those in the reference answer, balancing missing and extra claims (an F1 score).',
    about: 'Answer',
  },
  expected_behavior: {
    label: 'Expected behavior',
    question: 'Did the assistant respond the way the test expects?',
    lowMeans: 'A greeting got a factual answer or citations, or an out-of-scope question was answered instead of declined.',
    how: 'A simple check, not a judge model: greetings should get a friendly reply and out-of-scope questions should be declined, both without citations.',
    about: 'Behavior',
  },
};

export const METRIC_ORDER: MetricName[] = ['context_precision', 'context_recall', ...RANKED_METRICS, 'faithfulness', 'factual_correctness', 'expected_behavior'];

export const metricLabel = (name: string, cutoff?: number) => cutoff === undefined ? metricInfo(name).label : metricInfo(name).label.replace('@k', `@${cutoff}`);

export function metricInfo(name: string): MetricInfo {
  return name in METRIC_INFO ? METRIC_INFO[name as MetricName] : {label: name.replaceAll('_', ' '), question: '', lowMeans: '', how: '', about: 'Answer'};
}

/** Scores are shown with two decimals; no score is "N/A" (the metric did not apply or could not be computed). */
export function formatScore(value: number | null | undefined): string {
  return value === null || value === undefined ? 'N/A' : value.toFixed(2);
}

export type ScoreBand = 'strong' | 'mixed' | 'weak';

/**
 * A rule of thumb for reading a score, not a standard: judge models are noisy, so treat the bands as a way to find
 * what to look at first.
 */
export function scoreBand(value: number | null | undefined): {band: ScoreBand; label: string; tone: BadgeTone} | null {
  if (value === null || value === undefined) return null;
  if (value >= 0.8) return {band: 'strong', label: 'Strong', tone: 'success'};
  if (value >= 0.5) return {band: 'mixed', label: 'Mixed', tone: 'warning'};
  return {band: 'weak', label: 'Weak', tone: 'danger'};
}

/** Why a judge failed, in words that say what to do. An error is never a zero: that score was not measured. */
export function explainJudgeError(errorType: string | undefined): string {
  switch (errorType) {
    case 'IncompleteOutputException':
      return 'The judge model’s reply was cut off before it finished. Run again, or choose a judge model that can write longer replies.';
    case 'TimeoutError':
    case 'APITimeoutError':
    case 'ReadTimeout':
      return 'The judge took too long to reply. Raise the request timeout in Settings and run again.';
    case 'RateLimitError':
      return 'The provider asked us to slow down. Wait a moment and run again.';
    case 'ValidationError':
    case 'InstructorRetryException':
      return 'The judge’s reply could not be understood. Run again, or try a different judge model.';
    default:
      return 'The judge could not produce this score. Run again to retry.';
  }
}

export type MetricState = {kind: 'scored'; value: number} | {kind: 'not_applicable'; reason: string | null} | {kind: 'error'; message: string};

/** The kind of judge failure. Reports saved before it was recorded separately only have it inside the reason text. */
function judgeErrorType(metric: MetricResult): string | undefined {
  return metric.error_type ?? /^Judge failed \((\w+)\)/.exec(metric.reason ?? '')?.[1];
}

/** The three different things a metric can be: a score, not applicable, or a failure of the judge. */
export function metricState(metric: MetricResult): MetricState {
  if (metric.status === 'error') return {kind: 'error', message: explainJudgeError(judgeErrorType(metric))};
  if (metric.status === 'not_applicable' || metric.value === null) return {kind: 'not_applicable', reason: metric.reason};
  return {kind: 'scored', value: metric.value};
}
