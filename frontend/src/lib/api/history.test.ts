import {afterEach, describe, expect, it, vi} from 'vitest';
import {listExchanges, promoteExchange} from './history';

const row = {
  id: 'x1', release: 2, question: 'How long?', answer: '30 days. [1]', status: 'answered', unanswered: false,
  sources: [{document_id: 'd1', filename: 'policy.md', source_title: null, source_url: null, page: null, chunk: 1}],
  feedback: 'down', promoted_case_id: null, created_at: 't',
};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('visitor history', () => {
  it('lists exchanges in camelCase with the releases to filter by', async () => {
    const fetch = respond(200, {items: [row], total: 1, releases: [2, 1]});
    const page = await listExchanges('org-1', {status: '', feedback: '', release: null, limit: 50});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors?limit=50');
    expect(page.releases).toEqual([2, 1]);
    expect(page.items[0]).toMatchObject({id: 'x1', release: 2, feedback: 'down', promotedCaseId: null, createdAt: 't', unanswered: false});
  });

  it('sends only the filters that are set', async () => {
    const fetch = respond(200, {items: [], total: 0, releases: []});
    await listExchanges('org-1', {status: 'no_answer', feedback: 'down', release: 3, limit: 100});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors?limit=100&status=no_answer&feedback=down&release=3');
  });

  it('promotes with the words a person wrote', async () => {
    const fetch = respond(200, {...row, promoted_case_id: 'c1'});
    const exchange = await promoteExchange('org-1', 'x1', {documentId: 'd1', question: 'Q?', referenceAnswer: 'A.', kind: 'unanswerable'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors/x1/promote');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({document_id: 'd1', question: 'Q?', reference_answer: 'A.', kind: 'unanswerable'});
    expect(exchange.promotedCaseId).toBe('c1');
  });

  it('passes on the backend message when a question was already promoted', async () => {
    respond(409, {detail: 'This question is already in your evaluation questions.'});
    await expect(promoteExchange('org-1', 'x1', {documentId: 'd', question: 'Q', referenceAnswer: 'A', kind: 'answer'})).rejects.toThrow('already in your evaluation questions');
  });
});
