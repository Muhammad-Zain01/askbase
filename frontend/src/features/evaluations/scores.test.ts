import {describe, expect, it} from 'vitest';
import type {EvalResult} from '@/lib/api/evaluations';
import {diagnose, summarizeResult, summarizeRun} from './scores';

describe('summarizeRun', () => {
  it('averages retrieval, answer and everything measured', () => {
    const summary = summarizeRun({
      context_precision: {mean: 0.8},
      context_recall: {mean: 1},
      faithfulness: {mean: 0.6},
      factual_correctness: {mean: 0.4},
    });
    expect(summary.retrieval).toBeCloseTo(0.9);
    expect(summary.answer).toBeCloseTo(0.5);
    expect(summary.overall).toBeCloseTo(0.7);
  });

  it('leaves out a metric that has no average instead of counting it as zero', () => {
    const summary = summarizeRun({context_precision: {mean: 0.8}, context_recall: {mean: null}, faithfulness: {mean: null}, factual_correctness: {mean: 0.6}});
    expect(summary).toEqual({retrieval: 0.8, answer: 0.6, overall: expect.closeTo(0.7)});
  });

  it('has nothing to say when nothing was measured, and ignores the behavior check', () => {
    expect(summarizeRun({})).toEqual({overall: null, retrieval: null, answer: null});
    expect(summarizeRun(undefined)).toEqual({overall: null, retrieval: null, answer: null});
    expect(summarizeRun({expected_behavior: {mean: 1}}).overall).toBeNull();
  });
});

describe('summarizeResult', () => {
  const result = (metrics: NonNullable<EvalResult['data']['metrics']>): Pick<EvalResult, 'data'> => ({
    data: {case: {id: 'c', dataset_id: 'd', question: 'Q', reference_answer: 'A', evidence: [], kind: 'answer', review_status: 'approved'}, metrics},
  });

  it('skips judge errors and N/A for one question', () => {
    const summary = summarizeResult(
      result({
        context_precision: {value: 1, status: 'scored', reason: null},
        context_recall: {value: null, status: 'error', reason: 'Judge failed (TimeoutError).'},
        faithfulness: {value: null, status: 'not_applicable', reason: null},
        factual_correctness: {value: 0.5, status: 'scored', reason: null},
      }),
    );
    expect(summary).toEqual({retrieval: 1, answer: 0.5, overall: 0.75});
  });
});

describe('diagnose', () => {
  it('points at retrieval when answers are better than retrieval', () => {
    expect(diagnose({overall: 0.65, retrieval: 0.5, answer: 0.8})[0]).toMatch(/retrieval is the weaker part/);
  });

  it('points at the answers when retrieval is better than the answers', () => {
    expect(diagnose({overall: 0.65, retrieval: 0.9, answer: 0.4})[0]).toMatch(/answers do not use them/);
  });

  it('gives no tuning advice when the weaker side is still healthy', () => {
    expect(diagnose({overall: 0.94, retrieval: 0.88, answer: 0.99})[0]).toMatch(/both look healthy/);
    expect(diagnose({overall: 0.94, retrieval: 0.99, answer: 0.85})[0]).toMatch(/both look healthy/);
  });

  it('reads the level when the two are close', () => {
    expect(diagnose({overall: 0.9, retrieval: 0.9, answer: 0.88})[0]).toMatch(/both look healthy/);
    expect(diagnose({overall: 0.3, retrieval: 0.3, answer: 0.3})[0]).toMatch(/Both retrieval and answers need work/);
    expect(diagnose({overall: 0.65, retrieval: 0.65, answer: 0.65})[0]).toMatch(/mixed/);
  });

  it('works when only one of the two could be measured, and when neither could', () => {
    expect(diagnose({overall: 0.9, retrieval: 0.9, answer: null})[0]).toMatch(/healthy/);
    expect(diagnose({overall: null, retrieval: null, answer: null})[0]).toMatch(/nothing to read/);
  });
});
