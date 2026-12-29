import {describe, expect, it} from 'vitest';
import type {ResultLine, Run, Verdict} from '@/lib/api/evaluations';
import {compareResults, earlierRuns, lastOfSame} from './compare';

const result = (id: string, verdict: Verdict, fingerprint = id): ResultLine => ({question_id: id, question: id, fingerprint, verdict, summary: '', problems: []});

describe('compareResults', () => {
  it('names what broke and what was fixed', () => {
    const changes = compareResults(
      [result('a', 'failed'), result('b', 'passed'), result('c', 'passed'), result('d', 'failed')],
      [result('a', 'passed'), result('b', 'failed'), result('c', 'passed'), result('d', 'failed')],
    );
    expect([...changes]).toEqual([['a', 'broke'], ['b', 'fixed']]);
  });

  it('leaves out edited, new and not graded questions', () => {
    const changes = compareResults(
      [result('edited', 'failed', 'after'), result('new', 'failed'), result('unclear', 'not_graded'), result('was unclear', 'failed')],
      [result('edited', 'passed', 'before'), result('unclear', 'passed'), result('was unclear', 'not_graded')],
    );
    expect(changes.size).toBe(0);
  });
});

describe('earlierRuns', () => {
  const run = (id: string, created_at: string, status: Run['status'] = 'completed'): Run => ({
    id, target: 'draft', status, created_at, judge: {provider: 'openai', model: 'm'}, total: 1, passed: 1, failed: 0, not_graded: 0, ask_again: 0,
  });

  it('offers only finished runs from before, the latest first', () => {
    const current = run('now', '2026-12-04');
    const runs = [run('later', '2026-12-05'), current, run('stopped', '2026-12-03', 'failed'), run('second', '2026-12-02'), run('first', '2026-12-01')];
    expect(earlierRuns(runs, current).map((item) => item.id)).toEqual(['second', 'first']);
  });

  it('starts with the last run of the same Draft or version', () => {
    const current = run('now', '2026-12-04');
    const earlier = [{...run('version', '2026-12-03'), target: 'v2'}, run('draft', '2026-12-02')];
    expect(earlierRuns([current, ...earlier], current)).toHaveLength(2);
    expect(lastOfSame(earlier, current)?.id).toBe('draft');
    expect(lastOfSame(earlier, {...current, target: 'v3'})).toBeUndefined();
  });
});
