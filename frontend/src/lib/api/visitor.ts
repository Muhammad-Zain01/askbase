// What a visitor's browser calls: the hosted page and the widget. No owner sign-in; the backend answers only
// while Web chat is on, and only from the release its channel serves.
import {ActivitySchema, streamAnswer, type Progress} from './agent-stream';
import {z} from 'zod';
import {json, request, requestNoContent} from './http';
import {CitationSchema} from './conversations';

const AboutSchema = z.object({name: z.string(), show_sources: z.boolean()});

const AnswerSchema = z.object({
  /** Names the answer, so it can be rated. */
  id: z.string(),
  answer: z.string(),
  /** answered: from the documents; conversation: a greeting or thanks; no_answer: the documents do not say. */
  status: z.enum(['answered', 'conversation', 'no_answer']),
  citations: z.array(CitationSchema),
  activity: z.array(ActivitySchema).optional(),
  release: z.number().int().positive(),
});

export type VisitorAnswer = z.infer<typeof AnswerSchema>;

const base = (orgId: string) => `/api/v1/public/assistants/${encodeURIComponent(orgId)}`;

export const getPublicAssistant = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, AboutSchema, signal);

export const askVisitorQuestion = (orgId: string, question: string, options: {previousExchangeId?: string; signal?: AbortSignal; progress?: Progress} = {}) =>
  streamAnswer(`${base(orgId)}/chat`, {question, previous_exchange_id: options.previousExchangeId}, AnswerSchema, options.signal, options.progress);

export const reportVisitorPresence = (orgId: string, exchangeId: string, opened: boolean, revision: number) =>
  requestNoContent(`${base(orgId)}/answers/${encodeURIComponent(exchangeId)}/presence`, {
    ...json('POST', {opened, revision}),
    keepalive: !opened,
  });

export type Rating = 'up' | 'down';

/** A visitor's thumbs up or down on an answer. Rating again replaces the earlier rating. */
export const rateVisitorAnswer = (orgId: string, answerId: string, value: Rating) =>
  requestNoContent(`${base(orgId)}/answers/${encodeURIComponent(answerId)}/feedback`, json('POST', {value}));
