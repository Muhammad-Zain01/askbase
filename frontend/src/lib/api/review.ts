import {z} from 'zod';
import {json, request} from './http';

const value = z.union([z.string(), z.number(), z.boolean()]);
const result = z.discriminatedUnion('status', [
  z.object({status: z.literal('pending'), label: z.string(), action: z.enum(['insert', 'rpc', 'update']),
    values: z.record(z.string(), value), filters: z.array(z.object({name: z.string(), op: z.string(), value})),
    missing: z.boolean(), inputs: z.record(z.string(), value),
    fields: z.array(z.object({name: z.string(), type: z.string(), required: z.boolean()})),
    approval: z.string().regex(/^[a-zA-Z0-9_-]{43}$/)}).strict(),
  z.object({status: z.literal('completed'), rows: z.array(z.record(z.string(), value.nullable())).max(1)}).strict(),
  z.object({status: z.enum(['expired', 'declined', 'rejected', 'unknown'])}).strict(),
]);
export type Outcome = z.infer<typeof result>;
type Decision = 'review' | 'cancel' | 'confirm' | 'status' | 'revise';
export type Review = (action: Decision, approval?: string, inputs?: Record<string, string | number>) => Promise<Outcome>;
const live = new WeakMap<object, Review>();
export const reviewFor = (answer: object) => live.get(answer);

// The nonce belongs to this frame and turn only. Never serialize it with a chat or give it to the parent window.
export function bindReview(answer: object, path: string, id: unknown, proof: string) {
  const identifier = z.string().regex(/^[a-f0-9]{32}$/).parse(id);
  live.set(answer, (action, approval, inputs) => {
    const init = json('POST', {action, approval, inputs});
    return request(path + '/actions/' + identifier,
      {...init, headers: {...init.headers, 'X-AskBase-Review': proof}, cache: 'no-store'}, result);
  });
}
