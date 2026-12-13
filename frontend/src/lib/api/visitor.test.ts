import {streamFixture} from './stream-fixture';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {askVisitorQuestion, rateVisitorAnswer, reportVisitorPresence} from './visitor';

const respond = (status: number, body?: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body === undefined ? null : streamFixture(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('visitor calls', () => {
  it('asks the public endpoint with the history and reads the answer with its id', async () => {
    const answer = {id: 'a1', answer: '30 days. [1]', status: 'answered', citations: [], release: 3};
    const fetch = respond(200, answer);
    expect(await askVisitorQuestion('org 1', 'How long?', [{role: 'user', content: 'Hi'}])).toEqual(answer);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/public/assistants/org%201/chat');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({question: 'How long?', history: [{role: 'user', content: 'Hi'}]});
  });

  it('links a follow-up to the previous answer ID', async () => {
    const fetch = respond(200, {id: 'next', answer: 'Hello.', status: 'conversation', citations: [], release: 1});
    await askVisitorQuestion('org-1', 'And then?', [], {previousExchangeId: 'previous'});
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({
      question: 'And then?', history: [], previous_exchange_id: 'previous',
    });
  });

  it('shows the message when the assistant is not available', async () => {
    respond(404, {detail: 'This assistant is not available.'});
    await expect(askVisitorQuestion('org-1', 'Q', [])).rejects.toThrow('This assistant is not available.');
  });

  it('keeps the close request alive during navigation', async () => {
    const fetch = respond(204);
    await reportVisitorPresence('org-1', 'a/1', false, 17);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/public/assistants/org-1/answers/a%2F1/presence');
    expect(fetch.mock.calls[0]![1]?.keepalive).toBe(true);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({opened: false, revision: 17});
  });

  it('rates an answer', async () => {
    const fetch = respond(204);
    await rateVisitorAnswer('org-1', 'a/1', 'down');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/public/assistants/org-1/answers/a%2F1/feedback');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({value: 'down'});
  });
});
