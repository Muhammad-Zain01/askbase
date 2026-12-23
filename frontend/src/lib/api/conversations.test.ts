import {streamFixture} from './stream-fixture';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {answerConfirmation, askQuestion, deleteSession, listMessages, listSessions, MESSAGES_PAGE_MAX, renameSession} from './conversations';

const ORG = 'org-1';
const BASE = '/api/v1/orgs/org-1';

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(streamFixture(body, status));

const sentBody = (fetch: ReturnType<typeof respond>, call = 0): unknown => JSON.parse(fetch.mock.calls[call]![1]!.body as string);

afterEach(() => {
  vi.restoreAllMocks();
});

const citation = {id: 1, document_id: 'doc-1', filename: 'a.md', page: null, chunk: 0, text: 'Returns: 30 days.', score: 0.8};

describe('askQuestion', () => {
  it('starts a new session by sending no session id', async () => {
    const fetch = respond(200, {session_id: 's-1', message_id: 'm-2', answer: 'Thirty days.', citations: [citation]});
    const result = await askQuestion(ORG, 'How long?', null, 'draft');
    expect(sentBody(fetch)).toEqual({question: 'How long?', target: 'draft'});
    expect(result).toEqual({sessionId: 's-1', messageId: 'm-2', answer: 'Thirty days.', citations: [{id: 1, filename: 'a.md', page: null, chunk: 0, text: 'Returns: 30 days.', score: 0.8}]});
  });

  it('continues a session by sending its id', async () => {
    const fetch = respond(200, {session_id: 's-1', message_id: 'm-2', answer: 'Yes.', citations: []});
    await askQuestion(ORG, 'And after?', 's-1', 'r2');
    expect(sentBody(fetch)).toEqual({question: 'And after?', target: 'r2', session_id: 's-1'});
  });
});

describe('listSessions', () => {
  it('asks for one page and converts the fields', async () => {
    const fetch = respond(200, [{id: 's-1', title: 'Refunds', created_at: 'c', updated_at: 'u'}]);
    expect(await listSessions(ORG, {limit: 50, offset: 50})).toEqual([{id: 's-1', title: 'Refunds', createdAt: 'c', updatedAt: 'u'}]);
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/sessions?limit=50&offset=50`);
  });
});

describe('renameSession', () => {
  it('patches the title of an encoded session id', async () => {
    const fetch = respond(200, {id: 's 1', title: 'New name', created_at: 'c', updated_at: 'u'});
    await renameSession(ORG, 's 1', 'New name');
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/sessions/s%201`);
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(sentBody(fetch)).toEqual({title: 'New name'});
  });
});

describe('deleteSession', () => {
  it('accepts an empty 204 response', async () => {
    const fetch = respond(204, undefined);
    await expect(deleteSession(ORG, 's-1')).resolves.toBeUndefined();
    expect(fetch.mock.calls[0]![1]!.method).toBe('DELETE');
  });

  it('passes on the not-found message', async () => {
    respond(404, {detail: 'Conversation session not found.'});
    await expect(deleteSession(ORG, 'gone')).rejects.toThrow('Conversation session not found.');
  });
});

describe('listMessages', () => {
  const message = (position: number) => ({
    id: `m-${position}`,
    session_id: 's-1',
    position,
    role: position % 2 ? 'user' : 'assistant',
    content: `Message ${position}`,
    citations: position % 2 ? [] : [citation],
    created_at: 't',
  });

  it('asks page after page until one comes back short', async () => {
    const full = Array.from({length: MESSAGES_PAGE_MAX}, (_, index) => message(index + 1));
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(full)))
      .mockResolvedValueOnce(new Response(JSON.stringify([message(MESSAGES_PAGE_MAX + 1)])));
    const messages = await listMessages(ORG, 's-1');
    expect(messages).toHaveLength(MESSAGES_PAGE_MAX + 1);
    expect(messages[1]).toMatchObject({id: 'm-2', sessionId: 's-1', role: 'assistant', citations: [{id: 1}]});
    expect(fetch.mock.calls.map(([path]) => path)).toEqual([
      `${BASE}/sessions/s-1/messages?limit=${MESSAGES_PAGE_MAX}&offset=0`,
      `${BASE}/sessions/s-1/messages?limit=${MESSAGES_PAGE_MAX}&offset=${MESSAGES_PAGE_MAX}`,
    ]);
  });
});

describe('answerConfirmation', () => {
  it('sends the answer for one message and reads how it ended', async () => {
    const card = {status: 'deleted', label: 'Delete a person', app: 'Twenty', record: {name: 'Ann'}, expires_at: 'later'};
    const fetch = respond(200, card);
    expect(await answerConfirmation(ORG, 'm/1', 'delete')).toEqual(card);
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/messages/m%2F1/confirmation`);
    expect(sentBody(fetch)).toEqual({action: 'delete'});
  });
});
