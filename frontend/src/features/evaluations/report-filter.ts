// Which results of a report are shown, and in what order.
import type {Problem, ResultLine, Verdict} from '@/lib/api/evaluations';
import {PROBLEM} from './labels';

export type ResultFilter = 'all' | 'failed' | Problem;

const ORDER: Record<Verdict, number> = {failed: 0, not_graded: 1, passed: 2};

/** What needs a look comes first. Otherwise the order they were asked in. */
export const failedFirst = (results: ResultLine[]) => [...results].sort((one, other) => ORDER[one.verdict] - ORDER[other.verdict]);

export const filterResults = (results: ResultLine[], filter: ResultFilter) => results.filter((result) =>
  filter === 'all' || (filter === 'failed' ? result.verdict === 'failed' : result.problems.includes(filter)));

/** All, Failed, and every reason that a question of this report has. */
export function filterOptions(results: ResultLine[]) {
  const option = (value: ResultFilter, label: string) => ({value, label, count: filterResults(results, value).length});
  const reasons = (Object.keys(PROBLEM) as Problem[]).map((problem) => option(problem, PROBLEM[problem]));
  return [option('all', 'All'), option('failed', 'Failed'), ...reasons.filter((reason) => reason.count)];
}

/** Said when no result failed. A question that was not graded is no good news. */
export function nothingFailed(results: ResultLine[]): string {
  const open = results.filter((result) => result.verdict === 'not_graded').length;
  return open ? `Nothing failed. ${open} ${open === 1 ? 'was' : 'were'} not graded.` : 'Nothing failed';
}
