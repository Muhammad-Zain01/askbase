import {afterEach, describe, expect, it, vi} from 'vitest';
import {getDataset, getIndexInfo, generateDataset, ResultSchema, saveCase, startRun} from './evaluations';

const ORG = 'org-1';
const BASE = '/api/v1/orgs/org-1';

afterEach(() => vi.unstubAllGlobals());
describe('evaluation API contracts', () => {
  it('queues generation for the selected document', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({dataset_id: 'ds', job_id: 'job'}), {status: 202}));
    vi.stubGlobal('fetch', fetch);
    await expect(generateDataset(ORG, 'doc-1', 25)).resolves.toEqual({dataset_id: 'ds', job_id: 'job'});
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({document_id: 'doc-1', question_count: 25});
  });
  it('sends explicit evaluation scope', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({run_id: 'run', job_id: 'job'}), {status: 202})));
    vi.stubGlobal('fetch', fetch);
    await startRun(ORG, {datasetId: 'ds'}, 'document');
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({dataset_id: 'ds', scope: 'document', target: 'draft'});
    await startRun(ORG, {documentId: 'doc'}, 'library', 'r2');
    expect(JSON.parse(fetch.mock.calls[1]![1].body)).toEqual({document_id: 'doc', scope: 'library', target: 'r2'});
  });
  it('preserves judge errors as null rather than a zero score', () => {
    const result = ResultSchema.parse({
      id: 'r',
      run_id: 'run',
      case_id: 'case',
      status: 'error',
      data: {
        case: {
          id: 'case',
          dataset_id: 'ds',
          question: 'Why?',
          reference_answer: 'Because.',
          evidence: [],
          kind: 'answer',
          review_status: 'approved',
        },
        metrics: {faithfulness: {value: null, status: 'error', reason: 'Timeout'}},
      },
    });
    expect(result.data.metrics?.faithfulness?.value).toBeNull();
    expect(result.data.metrics?.faithfulness?.status).toBe('error');
  });

  it('reads how a document is indexed', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({document_id: 'a b', chunks: 7, chunk_settings: [{chunk_size: 1000, chunk_overlap: 150, chunks: 7}]})));
    vi.stubGlobal('fetch', fetch);
    const info = await getIndexInfo(ORG, 'a b');
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/evaluations/index?document_id=a%20b`);
    expect(info).toEqual({document_id: 'a b', chunks: 7, chunk_settings: [{chunk_size: 1000, chunk_overlap: 150, chunks: 7}]});
  });

  it('loads a dataset page with its saved passages, defaulting to none', async () => {
    const dataset = {id: 'ds', document_id: 'doc', name: 'n', revision: 3, status: 'ready', created_at: 't', source: {filename: 'a.md', content_hash: 'h'}, config: {generator_model: 'a/b', judge_model: 'a/b', question_count: 5, metrics: ['faithfulness'], timeout: 60, retries: 2, concurrency: 2}};
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(dataset))));
    expect((await getDataset(ORG, 'ds')).source.passages).toEqual([]);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({...dataset, source: {...dataset.source, passages: [{page: null, chunk: 1, text: 'Hello'}]}}))));
    expect((await getDataset(ORG, 'ds')).source.passages[0]?.text).toBe('Hello');
  });

  it('rejects an unknown case type instead of showing it as a document question', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({id: 'c', dataset_id: 'ds', question: 'Q', reference_answer: 'A', evidence: [], kind: 'trivia', review_status: 'approved'}))));
    await expect(saveCase(ORG, {id: 'c', dataset_id: 'ds', question: 'Q', reference_answer: 'A', evidence: [], kind: 'answer', review_status: 'approved'})).rejects.toThrow(/does not understand/);
  });

  it('sends a case back for editing without its ids', async () => {
    const saved = {id: 'c', dataset_id: 'ds', question: 'Q', reference_answer: 'A', evidence: [], kind: 'answer', review_status: 'approved'};
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(saved)));
    vi.stubGlobal('fetch', fetch);
    await saveCase(ORG, {...saved, kind: 'answer', review_status: 'approved'});
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/evaluations/cases/c`);
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({question: 'Q', reference_answer: 'A', evidence: [], kind: 'answer', review_status: 'approved'});
  });

  it('keeps the kind of judge failure when the backend reports it', () => {
    const result = ResultSchema.parse({
      id: 'r', run_id: 'run', case_id: 'c', status: 'error',
      data: {case: {id: 'c', dataset_id: 'ds', question: 'Why?', reference_answer: 'B.', evidence: [], kind: 'answer', review_status: 'approved'}, metrics: {faithfulness: {value: null, status: 'error', reason: 'Judge failed (TimeoutError).', error_type: 'TimeoutError'}}},
    });
    expect(result.data.metrics?.faithfulness?.error_type).toBe('TimeoutError');
  });
});
