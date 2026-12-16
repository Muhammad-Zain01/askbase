import {describe, expect, it} from 'vitest';
import {explainJudgeError, formatScore, metricInfo, metricState, scoreBand} from './metrics';

describe('formatScore', () => {
  it('shows two decimals and N/A for a missing score, never 0.00', () => {
    expect(formatScore(0.8499999999)).toBe('0.85');
    expect(formatScore(0)).toBe('0.00');
    expect(formatScore(null)).toBe('N/A');
    expect(formatScore(undefined)).toBe('N/A');
  });
});

describe('scoreBand', () => {
  it('splits scores into strong, mixed and weak, and has no band for N/A', () => {
    expect(scoreBand(0.95)?.band).toBe('strong');
    expect(scoreBand(0.8)?.band).toBe('strong');
    expect(scoreBand(0.79)?.band).toBe('mixed');
    expect(scoreBand(0.5)?.band).toBe('mixed');
    expect(scoreBand(0.49)?.band).toBe('weak');
    expect(scoreBand(0)?.band).toBe('weak');
    expect(scoreBand(null)).toBeNull();
  });
});

describe('metricState', () => {
  it('keeps a judge error apart from a zero score and from N/A', () => {
    expect(metricState({value: 0, status: 'scored', reason: null})).toEqual({kind: 'scored', value: 0});
    expect(metricState({value: null, status: 'not_applicable', reason: 'Behavior case.'})).toEqual({kind: 'not_applicable', reason: 'Behavior case.'});
    const error = metricState({value: null, status: 'error', reason: 'Judge failed (IncompleteOutputException).', error_type: 'IncompleteOutputException'});
    expect(error.kind).toBe('error');
    expect(error.kind === 'error' && error.message).toMatch(/cut off/);
  });
});

describe('metricState for reports saved before error types were recorded', () => {
  it('reads the failure type from the reason text', () => {
    const state = metricState({value: null, status: 'error', reason: 'Judge failed (IncompleteOutputException).'});
    expect(state.kind === 'error' && state.message).toMatch(/cut off/);
  });
});

describe('explainJudgeError', () => {
  it('explains safe categories without encouraging an uncertain paid retry', () => {
    expect(explainJudgeError('timeout')).toMatch(/charged/);
    expect(explainJudgeError('rate_limit')).toMatch(/slow down/);
    expect(explainJudgeError('incomplete_output')).toMatch(/cut off/);
    expect(explainJudgeError('invalid_output')).toMatch(/understood/);
  });

  it('says what to do for known failures and still helps for unknown ones', () => {
    expect(explainJudgeError('TimeoutError')).toMatch(/timeout/);
    expect(explainJudgeError('RateLimitError')).toMatch(/slow down/);
    expect(explainJudgeError('SomethingNew')).toMatch(/Run again/);
    expect(explainJudgeError(undefined)).toMatch(/Run again/);
  });
});

describe('metricInfo', () => {
  it('describes every metric the backend can report and tolerates an unknown one', () => {
    for (const name of ['context_precision', 'context_recall', 'faithfulness', 'factual_correctness', 'expected_behavior']) {
      expect(metricInfo(name).question).not.toBe('');
    }
    expect(metricInfo('brand_new_metric').label).toBe('brand new metric');
  });
});
