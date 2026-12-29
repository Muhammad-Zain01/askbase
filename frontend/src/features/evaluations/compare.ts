// What changed between two runs. Only a question that is identical in both, and was graded in both, can change.
import type {ResultLine, Run} from '@/lib/api/evaluations';

export type Change = 'broke' | 'fixed';

/** The finished runs before this one, newest first. */
export function earlierRuns(runs: Run[], current: Run): Run[] {
  return runs.filter((run) => run.status === 'completed' && run.id !== current.id && run.created_at < current.created_at);
}

/** What a report is compared with unless a person picks another: the last run of the same Draft or version. */
export const lastOfSame = (earlier: Run[], current: Run) => earlier.find((run) => run.target === current.target);

/** The changed questions by id. */
export function compareResults(results: ResultLine[], earlier: ResultLine[]): Map<string, Change> {
  const before = new Map(earlier.map((result) => [result.fingerprint, result.verdict]));
  const changes = new Map<string, Change>();
  for (const {question_id, fingerprint, verdict} of results) {
    const previous = before.get(fingerprint);
    if (previous === 'passed' && verdict === 'failed') changes.set(question_id, 'broke');
    if (previous === 'failed' && verdict === 'passed') changes.set(question_id, 'fixed');
  }
  return changes;
}
