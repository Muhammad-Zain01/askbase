import {AgentStore, consumeAgentStream, decodeAgentEventStream, type ChatAdapter} from '@agentdock-ai/react';
import {z} from 'zod';
import {ApiError, call, json} from './http';

export const ActivitySchema = z.object({
  toolCallId: z.string(),
  name: z.string(),
  input: z.object({query: z.string().optional(), provider: z.string().optional(), label: z.string().optional()}),
  status: z.enum(['running', 'complete', 'failed', 'stopped']),
  count: z.number().optional(),
  elapsed: z.number().optional(),
});
export type Activity = z.infer<typeof ActivitySchema>;
export type Progress = (activity: Activity[]) => void;

// The application owns saved messages. AgentDock owns the live run until the server commits the turn.
export async function streamAnswer<T>(path: string, body: {question: string; previous_exchange_id?: string}, schema: z.ZodType<T>, signal?: AbortSignal, progress?: Progress) {
  const store = new AgentStore();
  const adapter: ChatAdapter = {
    async *sendMessage({signal}) {
      const response = await call(path, json('POST', body), signal);
      if (!response.body) throw new ApiError('The response stream was empty.');
      yield* decodeAgentEventStream(response.body, {signal});
    },
  };
  const stop = store.subscribe(() => {
    const {agent} = store.getSnapshot();
    if (!progress || !agent.toolCalls.length) return;
    progress(
      agent.toolCalls.map((tool) => {
        const result = agent.toolResults.find((item) => item.toolCallId === tool.toolCallId);
        const error = agent.toolErrors.some((item) => item.toolCallId === tool.toolCallId);
        return ActivitySchema.parse({
          ...tool,
          status: error ? 'failed' : result ? 'complete' : 'running',
          elapsed: result?.output && typeof result.output === 'object' && 'elapsed' in result.output ? result.output.elapsed : undefined,
          count: result?.output && typeof result.output === 'object' && 'count' in result.output ? result.output.count : undefined,
        });
      }),
    );
  });
  try {
    const stream = adapter.sendMessage({text: body.question, signal: signal ?? new AbortController().signal});
    await consumeAgentStream(store, await stream, {signal});
    signal?.throwIfAborted();
    const {events} = store.getSnapshot();
    const end = events.at(-1);
    if (end?.type === 'run.failed') throw new ApiError(end.message);
    if (end?.type !== 'run.completed') throw new ApiError('The answer was interrupted.');
    const meta = end.content.find((part) => part.type === 'custom' && part.name === 'askbase.answer');
    const answer = end.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('');
    if (meta?.type !== 'custom' || !meta.data || typeof meta.data !== 'object' || !answer) throw new ApiError('Incomplete answer.');
    const result = schema.safeParse({...meta.data, answer});
    if (!result.success) throw new ApiError('The response did not match the expected answer format.');
    return result.data;
  } finally {
    stop();
  }
}
