import {describe, expect, it} from 'vitest';
import type {EvalResult, EvalRun} from '@/lib/api/evaluations';
import {behaviorChecks, describeIndex, evidenceRetrieval, filterResults, resultOutcome, runTotals} from './report';

const run = (changes: Partial<EvalRun> = {}): EvalRun => ({
  id: 'r', document_id: 'doc', dataset_id: 'ds', revision: 1, scope: 'library', status: 'completed', created_at: 'now',
  config: {rag: {chunk_size: 1200, chunk_overlap: 150}}, summary: {}, ...changes,
});
const entry = (document_id: string | null, chunk_size: number | null) => ({document_id, index_version: 'v', chunk_size, chunk_overlap: chunk_size === null ? null : 150});

const result = (status: string, metrics: NonNullable<EvalResult['data']['metrics']>, extra: Partial<EvalResult['data']> = {}): EvalResult => ({
  id: status, run_id: 'r', case_id: 'c', status,
  data: {case: {id: 'c', dataset_id: 'ds', question: 'Q', reference_answer: 'A', evidence: [], kind: 'answer', review_status: 'approved'}, metrics, ...extra},
});
const scored = (value: number) => ({value, status: 'scored' as const, reason: null});

describe('describeIndex', () => {
  it('reports the real chunking and flags that it is not the saved setting', () => {
    const info = describeIndex(run({corpus: [entry('doc', 1000), entry('doc', 1000)]}));
    expect(info).toEqual({actual: ['1000 characters, 150 overlap'], unknown: false, saved: '1200 characters, 150 overlap', mismatch: true});
  });

  it('does not flag a match, and ignores other documents in the library', () => {
    const info = describeIndex(run({corpus: [entry('doc', 1200), entry('other', 400)]}));
    expect(info?.mismatch).toBe(false);
    expect(info?.actual).toEqual(['1200 characters, 150 overlap']);
  });

  it('says unknown for a document indexed before settings were recorded', () => {
    expect(describeIndex(run({corpus: [entry('doc', null)]}))).toMatchObject({actual: [], unknown: true, mismatch: false});
  });

  it('has nothing to say about a run loaded without its corpus', () => {
    expect(describeIndex(run())).toBeNull();
  });
});

describe('resultOutcome and filterResults', () => {
  const ok = result('completed', {faithfulness: scored(0.9)});
  const weak = result('completed', {faithfulness: scored(0.3)});
  const judgeFailed = result('error', {faithfulness: {value: null, status: 'error', reason: 'x'}});
  const noScore = result('completed', {faithfulness: {value: null, status: 'not_applicable', reason: null}});

  it('separates failures from low scores, and does not treat N/A as a problem', () => {
    expect(resultOutcome(ok)).toBe('ok');
    expect(resultOutcome(weak)).toBe('weak');
    expect(resultOutcome(judgeFailed)).toBe('error');
    expect(resultOutcome(noScore)).toBe('ok');
    expect(resultOutcome(result('error', {}, {error: 'Rate limited.'}))).toBe('error');
  });

  it('can narrow a report to the questions that need attention', () => {
    expect(filterResults([ok, weak, judgeFailed, noScore], 'attention')).toEqual([weak, judgeFailed]);
    expect(filterResults([ok, weak], 'all')).toHaveLength(2);
  });
});

describe('behaviorChecks', () => {
  it('counts the greeting and out-of-scope tests that passed', () => {
    const behavior = (value: number) => result('completed', {expected_behavior: scored(value)});
    expect(behaviorChecks([behavior(1), behavior(0), behavior(1), result('completed', {faithfulness: scored(1)})])).toEqual({total: 3, passed: 2});
  });
});

describe('evidenceRetrieval', () => {
  const retrieved = [{id: 1, text: 'Links expire after 48 hours.', filename: 'a.md', score: 0.8, page: null}, {id: 2, text: 'Other text.', filename: 'a.md', score: 0.5, page: null}];
  const quote = (text: string) => ({text, page: null, chunk: null});

  it('says whether the passages the question came from were retrieved', () => {
    expect(evidenceRetrieval([quote('expire after 48 hours')], retrieved)).toMatchObject({status: 'found', items: [{foundIn: {id: 1}}]});
    expect(evidenceRetrieval([quote('invented')], retrieved).status).toBe('missed');
    expect(evidenceRetrieval([quote('expire after 48 hours'), quote('invented')], retrieved).status).toBe('partial');
    expect(evidenceRetrieval([], retrieved).status).toBe('none');
    expect(evidenceRetrieval([quote('  ')], retrieved).status).toBe('none');
  });
});

describe('runTotals', () => {
  it('adds up time and tokens, and keeps tokens unavailable when none were reported', () => {
    const withUsage = result('completed', {}, {execution: {answer: '', model: 'm', requested_model: 'm', fallback: false, latency_ms: 1000, usage: {total_tokens: 60}, citations: [], retrieved_contexts: []}, judge_usage: {total_tokens: 400}, judge_latency_ms: 3000});
    const without = result('completed', {}, {execution: {answer: '', model: 'm', requested_model: 'm', fallback: false, latency_ms: 500, usage: null, citations: [], retrieved_contexts: []}});
    expect(runTotals([withUsage, without])).toEqual({answerMs: 1500, judgeMs: 3000, answerTokens: 60, judgeTokens: 400});
    expect(runTotals([without])).toEqual({answerMs: 500, judgeMs: 0, answerTokens: null, judgeTokens: null});
  });
});
