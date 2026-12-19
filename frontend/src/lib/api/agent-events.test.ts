import {AgentStore, consumeAgentStream, decodeAgentEventStream} from '@agentdock-ai/react';
import {afterEach, expect, it, vi} from 'vitest';
import {askVisitorQuestion} from './visitor';
import {askQuestion} from './conversations';

const start = {type: 'run.started'};
const done = {type: 'run.completed', content: [{type: 'text', text: 'Café'}], finishReason: 'stop'};
const first = {name: 'retrieve_knowledge', input: {}, toolCallId: 'a'};
const second = {...first, toolCallId: 'b'};

function serialize(inputs: object[], replay = false) {
  const frames = inputs.map((item, index) =>
    JSON.stringify({
      ...item,
      protocolVersion: 3,
      runId: 'demo',
      phaseId: 'p',
      sequence: index + 1,
      logicalSequence: index + 1,
      eventId: String(index + 1),
      timestamp: '2026-12-13T00:00:00Z',
    }),
  );
  if (replay) frames.splice(2, 0, frames[1]!);
  return frames.map((value) => 'data: ' + value + '\r\n\r\n').join(': ping\n\n');
}

async function decode(inputs: object[], replay = false) {
  const data = new TextEncoder().encode(serialize(inputs, replay));
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of data) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const store = new AgentStore();
  await consumeAgentStream(store, decodeAgentEventStream(stream));
  return store.getSnapshot();
}

it('reconciles parallel calls, duplicates, split frames and one terminal answer', async () => {
  const snapshot = await decode(
    [
      start,
      {type: 'tool.called', toolCall: first},
      {type: 'tool.called', toolCall: second},
      {type: 'tool.completed', result: {...second, output: {}}},
      {type: 'tool.failed', error: {...first, error: 'Unavailable'}},
      done,
    ],
    true,
  );
  expect(snapshot.agent.toolCalls).toHaveLength(2);
  expect(snapshot.renderModel.turns).toHaveLength(1);
  expect(snapshot.agent.status).toBe('completed');
  expect((await decode([start, {type: 'run.cancelled'}])).agent.status).toBe('cancelled');
});

it('rejects invalid tool results and truncated streams', async () => {
  await expect(decode([start])).rejects.toThrow();
  await expect(decode([start, {type: 'tool.completed', result: {...first, output: {}}}])).rejects.toThrow();
});

afterEach(() => { vi.restoreAllMocks(); });

const ask = () => askQuestion('org', 'Hi', null, 'draft');
const visit = () => askVisitorQuestion({id: 'org', kind: 'web'}, 'Hi');
const headers = {'Content-Type': 'text/event-stream; charset=utf-8'};

it.each([ask, visit])('sanitizes dropped and malformed streams for %s', async (send) => {
  for (const payload of [null, '', serialize([start]), 'data: private-marker\n\n', 'data: {}\n\n']) {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(payload, {headers}));
    await expect(send()).rejects.toMatchObject({name: 'ApiError', message: expect.stringMatching(/empty|interrupted/i)});
    expect(fetch).toHaveBeenCalledOnce();
    fetch.mockRestore();
  }
});

it.each([401, 403, 404, 409, 422, 429, 502])('handles HTTP %i before starting either chat stream', async (status) => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{"detail":"Unavailable."}', {status}));
  for (const send of [ask, visit]) await expect(send()).rejects.toMatchObject({status, message: 'Unavailable.'});
  expect(fetch).toHaveBeenCalledTimes(2);
});

it.each([ask, visit])('distinguishes cancellation and failure for %s', async (send) => {
  const failure = {type: 'run.failed', code: 'answer_failed', message: 'Try later.'};
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementationOnce(async () =>
    new Response(serialize([start, failure]), {headers}),
  ).mockImplementationOnce(async () => new Response(serialize([start, {type: 'run.cancelled'}]), {headers}));
  await expect(send()).rejects.toMatchObject({name: 'ApiError', message: 'Try later.'});
  await expect(send()).rejects.toMatchObject({name: 'AbortError'});
  expect(fetch).toHaveBeenCalledTimes(2);
});
