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

const ExchangeSchema = z
  .object({
    id: z.string(),
    release: z.number().int().positive(),
    question: z.string(),
    answer: z.string(),
    status: z.enum(['answered', 'conversation', 'no_answer']),
    unanswered: z.boolean(),
    sources: z.array(SourceSchema),
    feedback: z.enum(['up', 'down']).nullable(),
    promoted_case_id: z.string().nullable(),
    created_at: z.string(),
  })
  .transform((row) => ({
    id: row.id,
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
  if (filters.status) query.set('status', filters.status);
  if (filters.feedback) query.set('feedback', filters.feedback);
  if (filters.release !== null) query.set('release', String(filters.release));
  return request(`${base(orgId)}?${query}`, {}, PageSchema, signal);
}

export const getVisitorConversation = (orgId: string, id: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/${encodeURIComponent(id)}/conversation`, {}, z.array(ExchangeSchema), signal);

export const promoteExchange = (orgId: string, id: string, promotion: Promotion) =>
  request(
    `${base(orgId)}/${encodeURIComponent(id)}/promote`,
    json('POST', {document_id: promotion.documentId, question: promotion.question, reference_answer: promotion.referenceAnswer, kind: promotion.kind}),
    ExchangeSchema,
  );
