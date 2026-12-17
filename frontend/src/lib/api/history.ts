import {z} from 'zod';
import {json, orgBase, request} from './http';

const SourceSchema = z.object({
  document_id: z.string().nullable(),
  filename: z.string(),
  source_title: z.string().nullable(),
  source_url: z.string().nullable(),
  page: z.number().int().nullable(),
  chunk: z.number().int(),
});

/** Where a visitor's question came in. Matches `channels` kinds on the backend. */
const ChannelSchema = z.enum(['web', 'api', 'slack']);
export type VisitorChannel = z.infer<typeof ChannelSchema>;

const ExchangeSchema = z
  .object({
    id: z.string(),
    conversation_id: z.string(),
    channel: ChannelSchema,
    release: z.number().int().positive(),
    question: z.string(),
    answer: z.string(),
    status: z.enum(['pending', 'answered', 'conversation', 'no_answer']),
    unanswered: z.boolean(),
    sources: z.array(SourceSchema),
    feedback: z.enum(['up', 'down']).nullable(),
    promoted_case_id: z.string().nullable(),
    created_at: z.string(),
  })
  .transform((row) => ({
    id: row.id,
    conversationId: row.conversation_id,
    channel: row.channel,
    /** The release that answered. */
    release: row.release,
    question: row.question,
    answer: row.answer,
    status: row.status,
    /** True when the documents did not answer the question. */
    unanswered: row.unanswered,
    sources: row.sources,
    feedback: row.feedback,
    /** The evaluation question made from this one, while it exists. */
    promotedCaseId: row.promoted_case_id,
    createdAt: row.created_at,
  }));

const PageSchema = z.object({items: z.array(ExchangeSchema), total: z.number().int(), releases: z.array(z.number().int())});

export type Exchange = z.output<typeof ExchangeSchema>;
export type ExchangePage = z.output<typeof PageSchema>;
export type ExchangeSource = z.infer<typeof SourceSchema>;

export interface ExchangeFilters {
  status: '' | 'no_answer';
  feedback: '' | 'down';
  /** A release number, or null for every release. */
  release: number | null;
  limit: number;
  offset?: number;
}

/** What a person writes to turn a visitor question into a draft evaluation question. */
export interface Promotion {
  documentId: string;
  question: string;
  referenceAnswer: string;
  kind: 'answer' | 'unanswerable';
}

const base = (orgId: string) => `${orgBase(orgId)}/visitors`;

export function listExchanges(orgId: string, filters: ExchangeFilters, signal?: AbortSignal) {
  const query = new URLSearchParams({limit: String(filters.limit)});
  if (filters.offset) query.set('offset', String(filters.offset));
  if (filters.status) query.set('status', filters.status);
  if (filters.feedback) query.set('feedback', filters.feedback);
  if (filters.release !== null) query.set('release', String(filters.release));
  return request(`${base(orgId)}?${query}`, {}, PageSchema, signal);
}

const ConversationStatusSchema = z.enum(['live', 'ended']);
const ConversationSchema = z.object({status: ConversationStatusSchema, exchanges: z.array(ExchangeSchema)});
const ConversationSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  channel: ChannelSchema,
  last_activity_at: z.string(),
  exchange_count: z.number().int(),
  helpful_count: z.number().int(),
  unhelpful_count: z.number().int(),
  status: ConversationStatusSchema,
}).transform((row) => ({
  id: row.id, title: row.title, channel: row.channel, lastActivityAt: row.last_activity_at, status: row.status,
  exchangeCount: row.exchange_count, helpfulCount: row.helpful_count, unhelpfulCount: row.unhelpful_count,
}));
const ConversationPageSchema = z.object({items: z.array(ConversationSummarySchema), total: z.number().int()});

export type VisitorConversationStatus = z.infer<typeof ConversationStatusSchema>;

export const listVisitorConversations = (orgId: string, limit: number, offset: number, signal?: AbortSignal) =>
  request(`${base(orgId)}/conversations?limit=${limit}&offset=${offset}`, {}, ConversationPageSchema, signal);

export const getVisitorConversation = (orgId: string, id: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/conversations/${encodeURIComponent(id)}`, {}, ConversationSchema, signal);

const ExchangePassageSchema = z.object({text: z.string()});

export const getExchangePassage = (orgId: string, exchangeId: string, sourceIndex: number, signal?: AbortSignal) =>
  request(`${base(orgId)}/${encodeURIComponent(exchangeId)}/sources/${sourceIndex}`, {}, ExchangePassageSchema, signal);

export const promoteExchange = (orgId: string, id: string, promotion: Promotion) =>
  request(
    `${base(orgId)}/${encodeURIComponent(id)}/promote`,
    json('POST', {document_id: promotion.documentId, question: promotion.question, reference_answer: promotion.referenceAnswer, kind: promotion.kind}),
    ExchangeSchema,
  );
