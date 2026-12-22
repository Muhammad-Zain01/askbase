// What a visitor's browser calls: the hosted page and the widget. No owner sign-in; the backend answers only
// while the selected channel is on, and only from the version its channel serves.
import {ActivitySchema, streamAnswer, type Progress} from './agent-stream';
import {z} from 'zod';
import {json, request, requestNoContent} from './http';
import {CitationSchema} from './conversations';
import {ChatAppearanceSchema, WidgetAppearanceSchema} from './appearance';

const AboutSchema = z.object({appearance: z.union([WidgetAppearanceSchema, ChatAppearanceSchema]).optional(), name: z.string(), show_sources: z.boolean(), welcome: z.string().optional(), autofocus: z.boolean().optional()});

const FormFieldSchema = z.object({label: z.string(), type: z.enum(['string', 'integer', 'number']), required: z.boolean()});
export type VisitorFormField = z.infer<typeof FormFieldSchema>;

const AnswerSchema = z.object({
  /** Names the answer, so it can be rated. */
  id: z.string(),
  answer: z.string(),
  /** answered: cites its sources; conversation: small talk or about the assistant; no_answer: the sources do not say. */
  status: z.enum(['answered', 'conversation', 'no_answer']),
  citations: z.array(CitationSchema),
  activity: z.array(ActivitySchema).optional(),
  version: z.number().int().positive(),
  /** The values the reply asks for. Submitting them sends an ordinary question. */
  form: z.array(FormFieldSchema).min(1).nullish(),
});

export type VisitorAnswer = z.infer<typeof AnswerSchema>;

export interface VisitorAddress {
  id: string;
  kind: 'web' | 'widget';
}

const base = ({id, kind}: VisitorAddress) =>
  `/api/v1/public/${kind === 'widget' ? 'widgets' : 'channels'}/${encodeURIComponent(id)}`;

export const getPublicAssistant = (channel: VisitorAddress, signal?: AbortSignal) => request(base(channel), {}, AboutSchema, signal);

export const askVisitorQuestion = (channel: VisitorAddress, question: string, options: {previousExchangeId?: string; signal?: AbortSignal; progress?: Progress} = {}) =>
  streamAnswer(`${base(channel)}/chat`, {question, previous_exchange_id: options.previousExchangeId}, AnswerSchema, options.signal, options.progress);

export const reportVisitorPresence = (channel: VisitorAddress, exchangeId: string, opened: boolean, revision: number) =>
  requestNoContent(`${base(channel)}/answers/${encodeURIComponent(exchangeId)}/presence`, {
    ...json('POST', {opened, revision}),
    keepalive: !opened,
  });

export type Rating = 'up' | 'down';

/** A visitor's thumbs up or down on an answer. Rating again replaces the earlier rating. */
export const rateVisitorAnswer = (channel: VisitorAddress, answerId: string, value: Rating) =>
  requestNoContent(`${base(channel)}/answers/${encodeURIComponent(answerId)}/feedback`, json('POST', {value}));
