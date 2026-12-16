import {z} from 'zod';
import {orgBase, request} from './http';

const count = z.int().nonnegative();
const day = z.iso.date();
const daily = z.union([
  z.strictObject({day, coverage: z.enum(['full', 'partial']), answered: count, conversation: count, no_answer: count}),
  z.strictObject({day, coverage: z.literal('unavailable'), answered: z.null(), conversation: z.null(), no_answer: z.null()}),
]);

const dashboard = z.strictObject({
  days: z.literal([7, 30]),
  timezone: z.literal('UTC'),
  requested_from: z.iso.datetime(),
  effective_from: z.iso.datetime(),
  computed_at: z.iso.datetime(),
  published: z.boolean(),
  release_status: z.enum(['none', 'live', 'unavailable']),
  live_release: z.int().positive().nullable(),
  active_conversations: count,
  completed: count,
  unanswered: count,
  up: count,
  down: count,
  daily: z.array(daily).max(30),
}).refine((data) => {
  if ((data.release_status === 'live') !== (data.live_release !== null)) return false;
  if (data.days !== data.daily.length || data.active_conversations > data.completed || data.up + data.down > data.completed) return false;
  const start = Date.parse(data.requested_from);
  const effective = Date.parse(data.effective_from);
  if (effective < start || effective > Date.parse(data.computed_at)) return false;
  let completed = 0;
  let unanswered = 0;
  for (const [index, bucket] of data.daily.entries()) {
    if (Date.parse(bucket.day) !== start + index * 86_400_000) return false;
    if (bucket.coverage === 'unavailable') continue;
    completed += bucket.answered + bucket.conversation + bucket.no_answer;
    unanswered += bucket.no_answer;
  }
  return completed === data.completed && unanswered === data.unanswered;
});

export type Dashboard = z.infer<typeof dashboard>;
export type DashboardDays = Dashboard['days'];

export function getDashboard(orgId: string, days: DashboardDays, signal?: AbortSignal) {
  return request(`${orgBase(orgId)}/dashboard?days=${days}`, {}, dashboard.refine(data => data.days === days), signal);
}
