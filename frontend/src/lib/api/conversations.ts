import {ActivitySchema, streamAnswer, type Progress} from './agent-stream';
import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

export const CitationSchema = z.object({
  id: z.number().int(),
  filename: z.string(),
  source_url: z.string().nullable().optional(),
  source_title: z.string().nullable().optional(),
  page: z.number().int().nullable(),
  chunk: z.number().int(),
  text: z.string(),
  score: z.number().nullable(),
  kind: z.enum(['indexed', 'web', 'tool']).optional(),
  fetched_at: z.string().nullish(),
  truncated: z.boolean().optional(),
});

const ConfirmationSchema = z.object({
  status: z.enum(['waiting', 'deleting', 'deleted', 'cancelled', 'failed', 'unconfirmed', 'expired']),
  label: z.string(),
  app: z.string(),
  record: z.record(z.string(), z.union([z.string(), z.number()])),
  expires_at: z.string(),
});

const RetrievalTraceSchema = z.object({
  /** A delete that waits for a click on the card under the answer. */
  confirmation: ConfirmationSchema.nullish(),
  status: z.enum(['answered', 'conversation', 'no_answer']).nullish(),
  requested_target: z.string().regex(/^(draft|latest|v[1-9]\d*)$/).nullish(),
  target: z.string().regex(/^(draft|v[1-9]\d*)$/).nullish(),
  activity: z.array(ActivitySchema).optional(),
  latency_ms: z.number().nonnegative(),
  passages: z.array(CitationSchema.extend({search: z.number().int().positive().optional(), rank: z.number().int().positive(), sent_to_model: z.boolean()})),
});

const ChatResultSchema = z
  .object({
    session_id: z.string(),
    message_id: z.string(),
    answer: z.string(),
    citations: z.array(CitationSchema),
    retrieval: RetrievalTraceSchema.nullish(),
  })
  .transform((row) => ({sessionId: row.session_id, messageId: row.message_id, answer: row.answer, citations: row.citations, ...(row.retrieval ? {retrieval: row.retrieval} : {})}));

const SessionSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .transform((row) => ({id: row.id, title: row.title, createdAt: row.created_at, updatedAt: row.updated_at}));

const StoredMessageSchema = z
  .object({
    id: z.string(),
    session_id: z.string(),
    position: z.number().int(),
    role: z.enum(['user', 'assistant']),
    content: z.string(),
    citations: z.array(CitationSchema),
    retrieval: RetrievalTraceSchema.nullish(),
    created_at: z.string(),
  })
  .transform((row) => ({
    id: row.id,
    sessionId: row.session_id,
    position: row.position,
    role: row.role,
    content: row.content,
    citations: row.citations,
    ...(row.retrieval ? {retrieval: row.retrieval} : {}),
    createdAt: row.created_at,
  }));

export type Citation = z.infer<typeof CitationSchema>;
export type Confirmation = z.infer<typeof ConfirmationSchema>;
export type ConfirmationAnswer = 'delete' | 'cancel';
export type RetrievalTrace = z.infer<typeof RetrievalTraceSchema>;
export type ChatResult = z.output<typeof ChatResultSchema>;
/** A saved conversation, from /sessions. */
export type ChatSession = z.output<typeof SessionSchema>;
/** A saved message, from /sessions/{id}/messages. */
export type StoredMessage = z.output<typeof StoredMessageSchema>;

/** Limits from backend/app/routers/session_router.py and conversation_router.py. */
export const SESSIONS_PAGE_MAX = 100;
export const MESSAGES_PAGE_MAX = 100;
export const MAX_SESSION_TITLE = 200;

const sessionPath = (orgId: string, sessionId: string) => `${orgBase(orgId)}/sessions/${encodeURIComponent(sessionId)}`;

/**
 * Asks a question. Without a session the backend starts one (titled after the question) and returns its id; with one,
 * the backend adds the turn to it and uses its saved history for follow-ups. `target` is what answers: `draft`
 * (the backend's default), `latest`, or a version such as `v2`.
 */
export function askQuestion(orgId: string, question: string, sessionId: string | null, target: string, signal?: AbortSignal, progress?: Progress): Promise<ChatResult> {
  const body = {question, target, ...(sessionId ? {session_id: sessionId} : {})};
  return streamAnswer(`${orgBase(orgId)}/chat`, body, ChatResultSchema, signal, progress);
}

/** Answers a delete card. The server accepts one answer, from the person who asked. */
export function answerConfirmation(orgId: string, messageId: string, action: ConfirmationAnswer): Promise<Confirmation> {
  return request(`${orgBase(orgId)}/messages/${encodeURIComponent(messageId)}/confirmation`, json('POST', {action}), ConfirmationSchema);
}

/** Saved conversations, most recently active first. */
export function listSessions(orgId: string, {limit, offset}: {limit: number; offset: number}, signal?: AbortSignal): Promise<ChatSession[]> {
  const query = new URLSearchParams({limit: String(limit), offset: String(offset)});
  return request(`${orgBase(orgId)}/sessions?${query}`, {method: 'GET'}, z.array(SessionSchema), signal);
}

export function renameSession(orgId: string, sessionId: string, title: string, signal?: AbortSignal): Promise<ChatSession> {
  return request(sessionPath(orgId, sessionId), json('PATCH', {title}), SessionSchema, signal);
}

/** Deletes a conversation and all of its messages. */
export function deleteSession(orgId: string, sessionId: string, signal?: AbortSignal): Promise<void> {
  return requestNoContent(sessionPath(orgId, sessionId), {method: 'DELETE'}, signal);
}

/** Every message in a conversation, oldest first. The backend pages them, so this asks until a page comes back short. */
export async function listMessages(orgId: string, sessionId: string, signal?: AbortSignal): Promise<StoredMessage[]> {
  const messages: StoredMessage[] = [];
  for (;;) {
    const query = new URLSearchParams({limit: String(MESSAGES_PAGE_MAX), offset: String(messages.length)});
    const page = await request(`${sessionPath(orgId, sessionId)}/messages?${query}`, {method: 'GET'}, z.array(StoredMessageSchema), signal);
    messages.push(...page);
    if (page.length < MESSAGES_PAGE_MAX) return messages;
  }
}
