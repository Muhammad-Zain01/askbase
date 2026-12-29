import {describe, expect, it} from 'vitest';
import type {Problem, ResultLine, Verdict} from '@/lib/api/evaluations';
import {failedFirst, filterOptions, filterResults, nothingFailed} from './report-filter';

const result = (id: string, verdict: Verdict, ...problems: Problem[]): ResultLine => ({question_id: id, question: id, fingerprint: id, verdict, summary: '', problems});
const results = [result('a', 'passed'), result('b', 'not_graded'), result('c', 'failed', 'missed', 'wrong'), result('d', 'failed', 'tool')];

describe('the results of a report', () => {
  it('puts failed ones first, then those that were not graded', () => {
    expect(failedFirst(results).map((item) => item.question_id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('offers only the reasons that occur, and one question can have two', () => {
    expect(filterOptions(results).map(({label, count}) => `${label} ${count}`)).toEqual([
      'All 4', 'Failed 2', 'Missed something 1', 'Got something wrong 1', 'Wrong tool 1']);
    expect(filterResults(results, 'wrong').map((item) => item.question_id)).toEqual(['c']);
  });

  it('does not call it good news when something was not graded', () => {
    expect(nothingFailed([result('a', 'passed')])).toBe('Nothing failed');
    expect(nothingFailed(results.slice(0, 2))).toBe('Nothing failed. 1 was not graded.');
  });
});
