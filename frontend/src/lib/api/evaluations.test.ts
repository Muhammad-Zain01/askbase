import {afterEach, describe, expect, it, vi} from 'vitest';
import {deleteQuestion, draftAnswer, generateQuestions, getResult, listQuestions, saveQuestion, startRun} from './evaluations';

const BASE = '/api/v1/orgs/org-1/evaluations';

function respond(status: number, body?: unknown) {
  const fetch = vi.fn().mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), {status}));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => vi.unstubAllGlobals());

describe('evaluation API contracts', () => {
  it('asks for every question and sends only the filters that are set', async () => {
    const fetch = respond(200, {items: [], total: 0, counts: {pending: 0, approved: 0}});
    await listQuestions('org-1', {status: '', search: ''});
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/questions?limit=500`);
    respond(200, {items: [], total: 0, counts: {pending: 0, approved: 0}});
    await listQuestions('org-1', {status: 'approved', search: 'a b'});
    expect(vi.mocked(globalThis.fetch).mock.calls[0]![0]).toBe(`${BASE}/questions?limit=500&status=approved&q=a+b`);
  });

  it('saves the whole question', async () => {
    const body = {question: 'Q?', expects: 'answer', good_answer: 'A.', expected_tool: null, sources: [], status: 'approved'} as const;
    const fetch = respond(200, {...body, id: 'q 1', bad_answer: null, origin: 'written', created_at: 't'});
    await expect(saveQuestion('org-1', 'q 1', {...body, sources: []})).resolves.toMatchObject({status: 'approved'});
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/questions/q%201`);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual(body);
  });

  it('writes questions from chosen documents, and drafts one answer', async () => {
    const fetch = respond(202, {job_id: 'j'});
    await expect(generateQuestions('org-1', ['d1', 'd2'], 9)).resolves.toEqual({job_id: 'j'});
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/questions/generate`);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({document_ids: ['d1', 'd2'], count: 9});
    respond(200, {good_answer: null, sources: []});
    await expect(draftAnswer('org-1', 'Q?')).resolves.toEqual({good_answer: null, sources: []});
  });

  it('starts a run with its target only', async () => {
    const fetch = respond(202, {run_id: 'r', job_id: 'j'});
    await expect(startRun('org-1', 'v2')).resolves.toEqual({run_id: 'r', job_id: 'j'});
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({target: 'v2'});
  });

  it('reads a result that could not be tested', async () => {
    respond(200, {question_id: 'q', question: 'Q?', expects: 'answer', good_answer: 'A.', bad_answer: null, expected_tool: null, verdict: 'not_graded',
      summary: 'The provider timed out.', problems: [], gap: null, tool_check: {problems: [], details: []}, warnings: [], cause: null, cause_passages: [], fingerprint: 'f', tested: null});
    await expect(getResult('org-1', 'r', 'q')).resolves.toMatchObject({verdict: 'not_graded', tested: null});
  });

  it('deletes without expecting a body', async () => {
    respond(204);
    await expect(deleteQuestion('org-1', 'q')).resolves.toBeUndefined();
  });
});
