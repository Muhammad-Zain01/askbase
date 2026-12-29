import {describe, expect, it} from 'vitest';
import type {Run} from '@/lib/api/evaluations';
import {questionState, runSummary} from './labels';

describe('questionState', () => {
  it('says when a question still needs its good answer', () => {
    expect(questionState({status: 'pending', expects: 'answer', good_answer: null}).label).toBe('Needs a good answer');
    expect(questionState({status: 'pending', expects: 'answer', good_answer: '30 days.'}).label).toBe('To review');
    expect(questionState({status: 'pending', expects: 'not_covered', good_answer: null}).label).toBe('To review');
    expect(questionState({status: 'approved', expects: 'answer', good_answer: '30 days.'}).label).toBe('Approved');
  });
});

describe('runSummary', () => {
  const run = (status: Run['status']): Run => ({
    id: 'r', target: 'draft', status, created_at: 't', judge: {provider: 'openai', model: 'm'}, total: 20, passed: 4, failed: 1, not_graded: 1, ask_again: 0,
  });

  it('counts what was tested while a run is going, and what passed once it ended', () => {
    expect(runSummary(run('running'))).toBe('6 of 20 tested');
    expect(runSummary(run('completed'))).toBe('4 of 20 passed');
    expect(runSummary(run('failed'))).toBe('4 of 20 passed');
  });
});
