import {z} from 'zod';
import type {QuestionInput} from './evaluations';
import {json, orgBase, request} from './http';

const SourceSchema = z.object({
  kind: z.enum(['indexed', 'web', 'tool']).optional(),
  document_id: z.string().nullable(),
  filename: z.string(),
  source_title: z.string().nullable(),
  source_url: z.string().nullable(),
  page: z.number().int().nullable(),
  chunk: z.number().int(),
  /** The position in `steps` of the call that found it. Missing on answers saved before calls were recorded. */
  step: z.number().int().nullish(),
});

/** One tool call behind an answer, in the shape the chats use for live activity. */
const StepSchema = z.object({
  name: z.string(),
  label: z.string().nullable(),
  provider: z.string().nullable(),
  status: z.enum(['complete', 'failed']),
  count: z.number().int().nullable(),
  elapsed: z.number().int().nullable(),
}).transform(({name, label, provider, status, count, elapsed}) => ({
  name, status, input: {label: label ?? undefined, provider: provider ?? undefined}, count: count ?? undefined, elapsed: elapsed ?? undefined,
}));

/** The kind of door a visitor's question came through. Matches `channels` kinds on the backend and outlives the channel. */
const ChannelSchema = z.enum(['web', 'widget', 'api', 'vapi', 'slack', 'gmail', 'telegram', 'whatsapp']);
export type VisitorChannel = z.infer<typeof ChannelSchema>;

const ExchangeSchema = z
  .object({
    id: z.string(),
    conversation_id: z.string(),
    channel_kind: ChannelSchema,
    // Null once the channel is removed; the kind stays.
    channel_id: z.string().nullable(),
    channel_name: z.string().nullable(),
    // The API key that asked. Null for people, and once its record is gone.
    key_name: z.string().nullish(),
    version: z.number().int().positive(),
    question: z.string(),
    answer: z.string(),
    status: z.enum(['pending', 'answered', 'conversation', 'no_answer']),
    unanswered: z.boolean(),
    sources: z.array(SourceSchema),
    steps: z.array(StepSchema),
    feedback: z.enum(['up', 'down']).nullable(),
    evaluation_question_id: z.string().nullable(),
    used_other_tools: z.boolean(),
    follow_up: z.boolean(),
    delivery_failed: z.boolean().optional(),
    delivery_reason: z.string().nullish(),
    created_at: z.string(),
  })
  .transform((row) => ({
    id: row.id,
    conversationId: row.conversation_id,
    channelKind: row.channel_kind,
    channelId: row.channel_id,
    channelName: row.channel_name,
    keyName: row.key_name ?? null,
    /** The version that answered. */
    version: row.version,
    question: row.question,
    answer: row.answer,
    status: row.status,
    /** True when the documents did not answer the question. */
    unanswered: row.unanswered,
    sources: row.sources,
    /** The tool calls in order. Empty when there were none, they were not recorded, or activity is hidden. */
    steps: row.steps,
    feedback: row.feedback,
    /** The evaluation question made from this one, while it exists. */
    evaluationQuestionId: row.evaluation_question_id,
    /** More than the documents was behind the answer. A test reads the documents only. */
    usedOtherTools: row.used_other_tools,
    /** It continued an earlier question. A test asks one question by itself. */
    followUp: row.follow_up,
    /** The reply may not have reached the person. `deliveryReason` says why, to owners and admins only. */
    deliveryFailed: row.delivery_failed ?? false,
    deliveryReason: row.delivery_reason ?? null,
    createdAt: row.created_at,
  }));

const PageSchema = z.object({items: z.array(ExchangeSchema), total: z.number().int(), versions: z.array(z.number().int())});

export type Exchange = z.output<typeof ExchangeSchema>;

export interface ExchangeFilters {
  status: '' | 'no_answer';
  feedback: '' | 'down';
  /** A version number, or null for every version. */
  version: number | null;
  limit: number;
  offset?: number;
}

/** A visitor question as a pending evaluation question. The server copies the answer itself. A bad one can come with the right one. */
export type Promotion =
  | {question: string; was_good: true}
  | ({was_good: false} & Pick<QuestionInput, 'question' | 'expects' | 'good_answer' | 'sources'>);

const base = (orgId: string) => `${orgBase(orgId)}/visitors`;

export function listExchanges(orgId: string, filters: ExchangeFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({limit: String(filters.limit)});
  if (filters.offset) query.set('offset', String(filters.offset));
  if (filters.status) query.set('status', filters.status);
  if (filters.feedback) query.set('feedback', filters.feedback);
  if (filters.version !== null) query.set('version', String(filters.version));
  return request(`${base(orgId)}?${query}`, {}, PageSchema, signal);
}

const ConversationStatusSchema = z.enum(['live', 'ended']);
const ConversationSchema = z.object({status: ConversationStatusSchema, exchanges: z.array(ExchangeSchema)});
const ConversationSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  channel_kind: ChannelSchema,
  channel_id: z.string().nullable(),
  channel_name: z.string().nullable(),
  last_activity_at: z.string(),
  exchange_count: z.number().int(),
  helpful_count: z.number().int(),
  unhelpful_count: z.number().int(),
  status: ConversationStatusSchema,
}).transform((row) => ({
  id: row.id, title: row.title, channelKind: row.channel_kind, channelId: row.channel_id, channelName: row.channel_name, lastActivityAt: row.last_activity_at, status: row.status,
  exchangeCount: row.exchange_count, helpfulCount: row.helpful_count, unhelpfulCount: row.unhelpful_count,
}));
const ConversationPageSchema = z.object({items: z.array(ConversationSummarySchema), total: z.number().int()});

export type VisitorConversationStatus = z.infer<typeof ConversationStatusSchema>;

/** `channelId` is one channel's id: conversations of a removed channel are listed unfiltered only. */
export interface ConversationFilters {channelId?: string; unhelpful?: boolean}

export const listVisitorConversations = (orgId: string, limit: number, offset: number, filters: ConversationFilters = {}, signal?: AbortSignal) => {
  const query = new URLSearchParams({limit: String(limit), offset: String(offset)});
  if (filters.channelId) query.set('channel_id', filters.channelId);
  if (filters.unhelpful) query.set('feedback', 'down');
  return request(`${base(orgId)}/conversations?${query}`, {}, ConversationPageSchema, signal);
};

export const getVisitorConversation = (orgId: string, id: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/conversations/${encodeURIComponent(id)}`, {}, ConversationSchema, signal);

const ExchangePassageSchema = z.object({text: z.string()});

export const getExchangePassage = (orgId: string, exchangeId: string, sourceIndex: number, signal?: AbortSignal) =>
  request(`${base(orgId)}/${encodeURIComponent(exchangeId)}/sources/${sourceIndex}`, {}, ExchangePassageSchema, signal);

const StepResponseSchema = z.object({
  /** What the assistant was given. Null on answers saved before responses were kept. */
  response: z.string().nullable(),
  /** What the service said when it refused the call. */
  reply: z.object({
    status: z.number().int(),
    text: z.string().nullable(),
    withheld: z.enum(['role', 'credential']).nullable(),
  }).nullable(),
});
export type StepResponse = z.output<typeof StepResponseSchema>;

export const getStepResponse = (orgId: string, exchangeId: string, step: number, signal?: AbortSignal) =>
  request(`${base(orgId)}/${encodeURIComponent(exchangeId)}/steps/${step}`, {}, StepResponseSchema, signal);

export const promoteExchange = (orgId: string, id: string, promotion: Promotion) =>
  request(
    `${base(orgId)}/${encodeURIComponent(id)}/promote`,
    json('POST', promotion),
    ExchangeSchema,
  );
