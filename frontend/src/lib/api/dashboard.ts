import {z} from 'zod';
import {orgBase, request} from './http';

const count = z.int().nonnegative();
const day = z.iso.date();
const daily = z.union([
  z.strictObject({day, coverage: z.enum(['full', 'partial']), answered: count, conversation: count, no_answer: count, conversations: count, up: count, down: count}),
  z.strictObject({day, coverage: z.literal('unavailable'), answered: z.null(), conversation: z.null(), no_answer: z.null(), conversations: z.null(), up: z.null(), down: z.null()}),
]);

// Each enabled channel and the version it serves. A pinned channel always has one.
const serving = z.strictObject({
  id: z.string(),
  name: z.string(),
  kind: z.enum(['web', 'widget', 'api', 'vapi', 'slack', 'gmail', 'telegram', 'whatsapp']),
  version: z.int().positive().nullable(),
  pinned: z.boolean(),
}).refine((channel) => !channel.pinned || channel.version !== null);

const dashboard = z.strictObject({
  days: z.literal([7, 30]),
  timezone: z.literal('UTC'),
  requested_from: z.iso.datetime(),
  effective_from: z.iso.datetime(),
  computed_at: z.iso.datetime(),
  published: z.boolean(),
  serving: z.array(serving),
  active_conversations: count,
  completed: count,
  unanswered: count,
  up: count,
  down: count,
  daily: z.array(daily).max(30),
}).refine((data) => {
  if (data.days !== data.daily.length || data.active_conversations > data.completed || data.up + data.down > data.completed) return false;
  const start = Date.parse(data.requested_from);
  const effective = Date.parse(data.effective_from);
  if (effective < start || effective > Date.parse(data.computed_at)) return false;
  let completed = 0;
  let unanswered = 0;
  let up = 0;
  let down = 0;
  for (const [index, bucket] of data.daily.entries()) {
    if (Date.parse(bucket.day) !== start + index * 86_400_000) return false;
    if (bucket.coverage === 'unavailable') continue;
    const exchanges = bucket.answered + bucket.conversation + bucket.no_answer;
    // A conversation counts on each day it was active, so the days are only checked against their own exchanges.
    if (bucket.conversations > exchanges || (exchanges > 0) !== (bucket.conversations > 0)) return false;
    completed += exchanges;
    up += bucket.up;
    down += bucket.down;
    unanswered += bucket.no_answer;
  }
  return completed === data.completed && unanswered === data.unanswered && up === data.up && down === data.down;
});

export type Dashboard = z.infer<typeof dashboard>;
export type DashboardDays = Dashboard['days'];

export function getDashboard(orgId: string, days: DashboardDays, signal?: AbortSignal) {
  return request(`${orgBase(orgId)}/dashboard?days=${days}`, {}, dashboard.refine(data => data.days === days), signal);
}
