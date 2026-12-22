import {streamFixture} from './stream-fixture';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {askVisitorQuestion, rateVisitorAnswer, reportVisitorPresence} from './visitor';

const respond = (status: number, body?: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(streamFixture(body, status));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('visitor calls', () => {
  it('asks the public endpoint without client history and reads the answer with its id', async () => {
    const answer = {id: 'a1', answer: '30 days. [1]', status: 'answered', citations: [], version: 3};
    const fetch = respond(200, answer);
    expect(await askVisitorQuestion({id: 'channel 1', kind: 'web'}, 'How long?')).toEqual(answer);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/public/channels/channel%201/chat');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({question: 'How long?'});
  });

  it('reads the fields a reply asks for', async () => {
    const form = [{label: 'Email', type: 'string', required: true}, {label: 'Team size', type: 'integer', required: false}];
    respond(200, {id: 'a1', answer: 'Please share your details.', status: 'conversation', citations: [], version: 3, form});
    expect((await askVisitorQuestion({id: 'channel-1', kind: 'web'}, 'A quote')).form).toEqual(form);
    respond(200, {id: 'a2', answer: 'Hi', status: 'conversation', citations: [], version: 3, form: null});
    expect((await askVisitorQuestion({id: 'channel-1', kind: 'web'}, 'Hi')).form).toBeNull();
  });

  it('links a follow-up to the previous answer ID', async () => {
    const fetch = respond(200, {id: 'next', answer: 'Hello.', status: 'conversation', citations: [], version: 1});
    await askVisitorQuestion({id: 'channel-1', kind: 'web'}, 'And then?', {previousExchangeId: 'previous'});
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({
      question: 'And then?', previous_exchange_id: 'previous',
    });
  });

  it('shows the message when the assistant is not available', async () => {
    respond(404, {detail: 'This assistant is not available.'});
    await expect(askVisitorQuestion({id: 'channel-1', kind: 'web'}, 'Q')).rejects.toThrow('This assistant is not available.');
  });

  it('keeps the close request alive during navigation', async () => {
    const fetch = respond(204);
    await reportVisitorPresence({id: 'channel-1', kind: 'web'}, 'a/1', false, 17);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/public/channels/channel-1/answers/a%2F1/presence');
    expect(fetch.mock.calls[0]![1]?.keepalive).toBe(true);
    expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body))).toEqual({opened: false, revision: 17});
  });

  it('keeps widget chat, feedback and presence on the widget surface', async () => {
    const channel = {id: 'shop', kind: 'widget'} as const;
    const fetch = respond(200, {id: 'a', answer: 'Hi', status: 'conversation', citations: [], version: 3});
    await askVisitorQuestion(channel, 'Hello');
    fetch.mockResolvedValue(streamFixture(undefined, 204));
    await rateVisitorAnswer(channel, 'a', 'up');
    await reportVisitorPresence(channel, 'a', true, 1);
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['chat', 'answers/a/feedback', 'answers/a/presence']
      .map(path => '/api/v1/public/widgets/shop/' + path));
  });

  it('rates an answer', async () => {
    const fetch = respond(204);
    await rateVisitorAnswer({id: 'channel-1', kind: 'web'}, 'a/1', 'down');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/public/channels/channel-1/answers/a%2F1/feedback');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({value: 'down'});
  });
});
