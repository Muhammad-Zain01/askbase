import {describe, expect, it} from 'vitest';
import type {EvaluationJob} from '@/lib/api/evaluations';
import {describeJob, isJobActive} from './jobs';

const job = (changes: Partial<EvaluationJob>): EvaluationJob => ({
  id: 'j', kind: 'evaluate', target_id: 't', title: 'Draft', status: 'running', completed: 0, total: 4, attempts: 1, error: null,
  created_at: '2026-12-02T10:00:00.000Z', finished_at: null, ...changes,
});

describe('describeJob', () => {
  it('shows real progress while questions are tested, never past the total', () => {
    expect(describeJob(job({completed: 1}))).toEqual({title: 'Testing question 2 of 4', progress: 25});
    expect(describeJob(job({completed: 4})).title).toBe('Testing question 4 of 4');
  });

  it('counts documents while questions are written, and shows no bar while a job waits', () => {
    expect(describeJob(job({kind: 'generate', completed: 2}))).toEqual({title: 'Writing questions · document 3 of 4', progress: 50});
    expect(describeJob(job({status: 'queued'})).progress).toBeNull();
  });

  it('says why a job stopped', () => {
    expect(describeJob(job({status: 'failed', error: 'The OpenRouter account has insufficient credits.'}))).toEqual({
      title: 'The evaluation stopped', detail: 'The OpenRouter account has insufficient credits.', progress: null});
    expect(describeJob(job({kind: 'generate', status: 'failed'})).title).toBe('Question generation stopped');
  });

  it('offers a finished run again after a service outage', () => {
    expect(describeJob(job({status: 'completed', completed: 4}), 1)).toEqual({
      title: '1 question could not be graded', detail: 'A service did not work. Continue asks again.', progress: null});
  });
});

describe('isJobActive', () => {
  it('is true only for queued and running jobs', () => {
    expect((['queued', 'running', 'completed', 'failed'] as const).map((status) => isJobActive({status}))).toEqual([true, true, false, false]);
  });
});
