import {describe, expect, it} from 'vitest';
import type {EvalRun} from '@/lib/api/evaluations';
import {evalRun, runConfig} from './test-fixtures';
import {canCompare, delta, differences, incompatibilities, sameQuestions, trend} from './comparison';

type Config = Parameters<typeof runConfig>[0];
const run = (changes: Partial<EvalRun> = {}, config: Config = {}): EvalRun => evalRun({config: runConfig(config), ...changes});
const other = (changes: Partial<EvalRun> = {}, config: Config = {}) => run({id: 'b', ...changes}, config);

describe('sameQuestions', () => {
  it('trusts the fingerprint over the revision number, which moves when unapproved questions are edited', () => {
    expect(sameQuestions(run({revision: 2}, {dataset_fingerprint: 'x'}), other({revision: 5}, {dataset_fingerprint: 'x'}))).toBe(true);
    expect(sameQuestions(run({revision: 2}, {dataset_fingerprint: 'x'}), other({revision: 2}, {dataset_fingerprint: 'y'}))).toBe(false);
  });

  it('does not care which question set the questions came from when the fingerprints match', () => {
    expect(sameQuestions(run({dataset_id: 'a'}), other({dataset_id: 'b'}))).toBe(true);
  });
});

describe('incompatibilities', () => {
  it('allows an answer-model experiment on the same questions and grading', () => {
    expect(canCompare(run(), other({}, {rag: {chat_model: 'test/new'}}))).toBe(true);
  });

  it('gives a reason for each kind of mismatch', () => {
    expect(incompatibilities(run(), other({}, {dataset_fingerprint: 'other'}))).toContain('It asked different questions (the approved questions changed between the runs).');
    expect(incompatibilities(run(), other({scope: 'document'}))[0]).toMatch(/different scope/);
    expect(incompatibilities(run(), other({}, {judge_model: 'another/judge', timeout: 90}))[0]).toBe('It was graded differently (judge model, request timeout).');
    expect(incompatibilities(run(), other({status: 'completed_with_errors'}))[0]).toMatch(/finished with errors/);
    expect(incompatibilities(run(), other({status: 'running'}))[0]).toMatch(/not finished/);
    expect(incompatibilities(run({status: 'completed_with_errors'}), other())[0]).toMatch(/you are viewing/);
    expect(incompatibilities(run(), run())[0]).toBe('This is the report you are viewing.');
  });
});

describe('differences', () => {
  it('lists only what changed between the two runs', () => {
    const rows = differences(run({}, {rag: {chat_model: 'a/new'}}), other({}, {rag: {chat_model: 'a/old'}}));
    expect(rows).toEqual([{label: 'Answer model', current: 'a/new', baseline: 'a/old'}]);
  });

  it('compares the draft with a version: same questions, and the target and its settings differ', () => {
    const draft = run({}, {target: 'draft', rag: {instructions: 'Be thorough.', top_k: 8}});
    const live = other({}, {target: 'v3', rag: {instructions: '', top_k: 5}});
    expect(canCompare(draft, live)).toBe(true);
    expect(differences(draft, live)).toEqual([
      {label: 'Tested', current: 'Draft', baseline: 'Version 3'},
      {label: 'Instructions', current: 'Be thorough.', baseline: 'None'},
      {label: 'Passages retrieved (top-k)', current: '8', baseline: '5'},
    ]);
  });

  it('compares how the document was really indexed, when both runs recorded it', () => {
    const corpus = (size: number) => [{document_id: 'doc', index_version: 'v', chunk_size: size, chunk_overlap: 150}];
    const rows = differences(run({corpus: corpus(600)}), other({corpus: corpus(1000)}));
    expect(rows.find((row) => row.label === 'Index chunking')).toEqual({label: 'Index chunking', current: '600 characters, 150 overlap', baseline: '1000 characters, 150 overlap'});
  });
});

describe('trend and delta', () => {
  it('ignores changes within judge noise and treats a missing score as unknown', () => {
    expect(trend(0.9, 0.7)).toBe('better');
    expect(trend(0.5, 0.7)).toBe('worse');
    expect(trend(0.72, 0.7)).toBe('same');
    expect(trend(null, 0.7)).toBe('unknown');
    expect(delta(0.9, 0.5)).toBeCloseTo(0.4);
    expect(delta(null, 0.5)).toBeNull();
  });
});

it('blocks a different judge or ranking protocol and shows answer provider changes', () => {
  expect(canCompare(run(), other({}, {judge_provider: 'openai'}))).toBe(false);
  expect(canCompare(run(), other({}, {ranking: 'different'}))).toBe(false);
  expect(differences(run(), other({}, {rag: {provider: 'openai'}})).map((row) => row.label)).toContain('Answer provider');
});
