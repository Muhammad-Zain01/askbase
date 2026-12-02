// The three headline numbers of a report, and what they say about where to look next.
//
//   Retrieval quality  = did the system find the right passages?   (context precision, context recall)
//   Answer quality     = did the model use them well? A judge LLM   (faithfulness, factual correctness)
//                        scores this part.
//   Overall            = the average of every score that was measured.
//
// Every score is the plain average of the metrics it covers, with no weighting: simple enough to check by hand.
import type {EvalResult, MetricAggregate} from '@/lib/api/evaluations';
import {metricState} from './metrics';

export const RETRIEVAL_METRICS = ['context_precision', 'context_recall'] as const;
export const ANSWER_METRICS = ['faithfulness', 'factual_correctness'] as const;
export const SCORED_METRICS = [...RETRIEVAL_METRICS, ...ANSWER_METRICS] as const;

export interface ScoreSummary {
  overall: number | null;
  retrieval: number | null;
  answer: number | null;
}

const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

function summarize(read: (name: string) => number | null): ScoreSummary {
  const some = (names: readonly string[]) => names.map(read).filter((value): value is number => value !== null);
  return {overall: average(some(SCORED_METRICS)), retrieval: average(some(RETRIEVAL_METRICS)), answer: average(some(ANSWER_METRICS))};
}

/** The headline scores of a whole run, from its saved per-metric averages. A metric with no average is left out. */
export function summarizeRun(metrics: Record<string, Pick<MetricAggregate, 'mean'>> | undefined): ScoreSummary {
  return summarize((name) => metrics?.[name]?.mean ?? null);
}

/** The same three scores for one question. Judge errors and N/A are left out, never counted as zero. */
export function summarizeResult(result: Pick<EvalResult, 'data'>): ScoreSummary {
  return summarize((name) => {
    const metric = result.data.metrics?.[name];
    const state = metric ? metricState(metric) : null;
    return state?.kind === 'scored' ? state.value : null;
  });
}

const GAP = 0.1;
/** Below this, a score is something to act on. Above it, being a little behind the other side is not worth advice. */
const HEALTHY = 0.8;

/** A short reading of a report in plain words: what is healthy, what is weak, and what to try. */
export function diagnose({overall, retrieval, answer}: ScoreSummary): string[] {
  if (overall === null) return ['No score could be measured, so there is nothing to read yet. Check for errors above, then run again.'];
  if (retrieval !== null && answer !== null) {
    if (retrieval < HEALTHY && retrieval + GAP < answer) {
      return [
        'Answers are good when the right passages are found, so retrieval is the weaker part.',
        'Try a different chunk size or overlap (then upload the document again), or retrieve more passages.',
      ];
    }
    if (answer < HEALTHY && answer + GAP < retrieval) {
      return [
        'The right passages are being found, but the answers do not use them faithfully or correctly.',
        'Try a stronger answer model, or open the questions marked “Needs attention” to see where the answer drifts from the passages.',
      ];
    }
  }
  if (overall >= HEALTHY) return ['Retrieval and answers both look healthy. Open the questions marked “Needs attention”, if any, for the remaining gaps.'];
  if (overall < 0.5) return ['Both retrieval and answers need work. Start with retrieval: an answer can only be as good as the passages it is given.'];
  return ['Results are mixed. Open the questions marked “Needs attention” to see what went wrong.'];
}
