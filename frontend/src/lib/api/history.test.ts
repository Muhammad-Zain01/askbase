import {afterEach, describe, expect, it, vi} from 'vitest';
import {getExchangePassage, getVisitorConversation, listExchanges, listVisitorConversations, promoteExchange} from './history';

const row = {
  id: 'x1', conversation_id: 'c 1', channel_kind: 'slack', channel_id: 's1', channel_name: 'Support', version: 2, question: 'How long?', answer: '30 days. [1]', status: 'answered', unanswered: false,
  sources: [{document_id: 'd1', filename: 'policy.md', source_title: null, source_url: null, page: null, chunk: 1, step: 0}],
  steps: [{name: 'retrieve_knowledge', label: null, provider: null, status: 'complete', count: 6, elapsed: null}],
  feedback: 'down', promoted_case_id: null, created_at: 't',
};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('visitor history', () => {
  it('lists exchanges in camelCase with the versions to filter by', async () => {
    const fetch = respond(200, {items: [row], total: 1, versions: [2, 1]});
    const page = await listExchanges('org-1', {status: '', feedback: '', version: null, limit: 50});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors?limit=50');
    expect(page.versions).toEqual([2, 1]);
    expect(page.items[0]!.steps).toEqual([{name: 'retrieve_knowledge', input: {}, status: 'complete', count: 6}]);
    expect(page.items[0]!.sources[0]!.step).toBe(0);
    expect(page.items[0]).toMatchObject({id: 'x1', channelKind: 'slack', channelId: 's1', channelName: 'Support', version: 2, feedback: 'down', promotedCaseId: null,
  deliveryFailed: false,
  deliveryReason: null, createdAt: 't', unanswered: false});
  });

  it('sends only the filters that are set', async () => {
    const fetch = respond(200, {items: [], total: 0, versions: []});
    await listExchanges('org-1', {status: 'no_answer', feedback: 'down', version: 3, limit: 100});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors?limit=100&status=no_answer&feedback=down&version=3');
  });

  it('opens a conversation by its stable id and keeps exchange feedback', async () => {
    const fetch = respond(200, {status: 'live', exchanges: [row]});
    const session = await getVisitorConversation('org-1', 'c 1');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors/conversations/c%201');
    expect(session.exchanges[0]).toMatchObject({id: 'x1', conversationId: 'c 1', feedback: 'down'});
  });

  it('opens the passage of a particular source on the saved exchange', async () => {
    const fetch = respond(200, {text: 'Returns are accepted within 30 days.'});
    const passage = await getExchangePassage('org-1', 'x 1', 2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors/x%201/sources/2');
    expect(passage.text).toBe('Returns are accepted within 30 days.');
  });

  it('loads paged conversation summaries', async () => {
    const fetch = respond(200, {total: 51, items: [{
      id: 'c1', title: 'How long?', channel_kind: 'api', channel_id: null, channel_name: null, status: 'ended', last_activity_at: 'now',
      exchange_count: 2, helpful_count: 1, unhelpful_count: 1,
    }]});
    const page = await listVisitorConversations('org-1', 50, 50);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors/conversations?limit=50&offset=50');
    expect(page.items[0]).toMatchObject({channelKind: 'api', channelId: null, channelName: null, exchangeCount: 2, helpfulCount: 1, unhelpfulCount: 1, status: 'ended'});
  });

  it('filters conversations by channel and unhelpful ratings', async () => {
    const fetch = respond(200, {total: 0, items: []});
    await listVisitorConversations('org-1', 50, 0, {channelId: 's 1', unhelpful: true});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/visitors/conversations?limit=50&offset=0&channel_id=s+1&feedback=down');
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
