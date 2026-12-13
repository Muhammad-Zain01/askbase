import {AgentStore, consumeAgentStream, decodeAgentEventStream} from '@agentdock-ai/react';
import {expect, it} from 'vitest';

const start = {type: 'run.started'};
const done = {type: 'run.completed', content: [{type: 'text', text: 'Café'}], finishReason: 'stop'};
const first = {name: 'retrieve_knowledge', input: {}, toolCallId: 'a'};
const second = {...first, toolCallId: 'b'};

async function decode(inputs: object[], replay = false) {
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
  const data = new TextEncoder().encode(frames.map((value) => 'data: ' + value + '\r\n\r\n').join(': ping\n\n'));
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
