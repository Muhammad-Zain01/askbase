import {z} from 'zod';
import {json, request, requestNoContent} from './http';

const CitationSchema = z.object({
  id: z.number().int(),
  filename: z.string(),
  source_url: z.string().nullable().optional(),
  source_title: z.string().nullable().optional(),
  page: z.number().int().nullable(),
  chunk: z.number().int(),
  text: z.string(),
  score: z.number(),
});

const RetrievalTraceSchema = z.object({
  latency_ms: z.number().nonnegative(),
  passages: z.array(CitationSchema.extend({rank: z.number().int().positive(), sent_to_model: z.boolean()})),
});

const ChatResultSchema = z
  .object({
    session_id: z.string(),
    answer: z.string(),
    citations: z.array(CitationSchema),
    retrieval: RetrievalTraceSchema.nullish(),
  })
  .transform((row) => ({sessionId: row.session_id, answer: row.answer, citations: row.citations, ...(row.retrieval ? {retrieval: row.retrieval} : {})}));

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
export type RetrievalTrace = z.infer<typeof RetrievalTraceSchema>;
export type ChatResult = z.output<typeof ChatResultSchema>;
/** A saved conversation, from /api/sessions. */
export type ChatSession = z.output<typeof SessionSchema>;
/** A saved message, from /api/sessions/{id}/messages. */
export type StoredMessage = z.output<typeof StoredMessageSchema>;

/** Limits from backend/app/routers/session_router.py and conversation_router.py. */
export const SESSIONS_PAGE_MAX = 100;
export const MESSAGES_PAGE_MAX = 100;
export const MAX_SESSION_TITLE = 200;

const sessionPath = (sessionId: string) => `/api/sessions/${encodeURIComponent(sessionId)}`;

/**
 * Asks a question. Without a session the backend starts one (titled after the question) and returns its id; with one,
 * the backend adds the turn to it and uses its saved history for follow-ups.
 */
export function askQuestion(question: string, sessionId: string | null, signal?: AbortSignal): Promise<ChatResult> {
  return request('/api/chat', json('POST', sessionId ? {question, session_id: sessionId} : {question}), ChatResultSchema, signal);
}

/** Saved conversations, most recently active first. */
export function listSessions({limit, offset}: {limit: number; offset: number}, signal?: AbortSignal): Promise<ChatSession[]> {
  const query = new URLSearchParams({limit: String(limit), offset: String(offset)});
  return request(`/api/sessions?${query}`, {method: 'GET'}, z.array(SessionSchema), signal);
}

export function renameSession(sessionId: string, title: string, signal?: AbortSignal): Promise<ChatSession> {
  return request(sessionPath(sessionId), json('PATCH', {title}), SessionSchema, signal);
}

/** Deletes a conversation and all of its messages. */
export function deleteSession(sessionId: string, signal?: AbortSignal): Promise<void> {
  return requestNoContent(sessionPath(sessionId), {method: 'DELETE'}, signal);
}

/** Every message in a conversation, oldest first. The backend pages them, so this asks until a page comes back short. */
export async function listMessages(sessionId: string, signal?: AbortSignal): Promise<StoredMessage[]> {
  const messages: StoredMessage[] = [];
  for (;;) {
    const query = new URLSearchParams({limit: String(MESSAGES_PAGE_MAX), offset: String(messages.length)});
    const page = await request(`${sessionPath(sessionId)}/messages?${query}`, {method: 'GET'}, z.array(StoredMessageSchema), signal);
    messages.push(...page);
    if (page.length < MESSAGES_PAGE_MAX) return messages;
  }
}
