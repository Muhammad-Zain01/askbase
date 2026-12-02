import {describe, expect, it} from 'vitest';
import type {EvalJob} from '@/lib/api/evaluations';
import {describeJob, isJobActive} from './jobs';

const created = '2026-12-02T10:00:00.000Z';
const at = (seconds: number) => Date.parse(created) + seconds * 1000;
const job = (changes: Partial<EvalJob>): EvalJob => ({id: 'j', kind: 'evaluate', target_id: 't', status: 'running', completed: 0, total: 4, attempts: 1, error: null, created_at: created, ...changes});

describe('describeJob', () => {
  it('shows real progress while questions are answered', () => {
    const view = describeJob(job({completed: 1}), at(75));
    expect(view.title).toBe('Answering and scoring question 2 of 4');
    expect(view.progress).toBe(25);
    expect(view.detail).toContain('1m 15s');
  });

  it('never shows a question number past the total', () => {
    expect(describeJob(job({completed: 4}), at(1)).title).toBe('Answering and scoring question 4 of 4');
  });

  it('shows elapsed time instead of a bar while generating', () => {
    const view = describeJob(job({kind: 'generate', total: 25}), at(42));
    expect(view).toMatchObject({title: 'Generating questions…', progress: null, canRetry: false});
    expect(view.detail).toContain('42s');
  });

  it('explains a failure, offers a retry and says finished work is kept for evaluations', () => {
    const run = describeJob(job({status: 'failed', error: 'The OpenRouter account has insufficient credits.'}), at(5));
    expect(run).toMatchObject({tone: 'danger', canRetry: true});
    expect(run.detail).toContain('insufficient credits');
    expect(run.detail).toContain('already answered are kept');
    const generate = describeJob(job({kind: 'generate', status: 'failed', error: null}), at(5));
    expect(generate.title).toBe('Question generation failed');
    expect(generate.detail).not.toContain('already answered');
  });

  it('waits quietly when queued', () => {
    expect(describeJob(job({status: 'queued'}), at(3))).toMatchObject({title: 'Waiting to start the evaluation', progress: null});
  });
});

describe('isJobActive', () => {
  it('is true only for queued and running jobs', () => {
    expect(['queued', 'running', 'completed', 'failed'].map((status) => isJobActive({status: status as EvalJob['status']}))).toEqual([true, true, false, false]);
  });
});
