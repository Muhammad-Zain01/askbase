// Small, pure rules for keeping the saved-conversation list in the order the backend uses: most recently active first.
import type {ChatSession} from '@/lib/api';

const newestFirst = (a: ChatSession, b: ChatSession) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);

/** Adds or replaces one session (after a rename, say) and keeps the order. */
export function upsertSession(sessions: ChatSession[], session: ChatSession): ChatSession[] {
  return [...sessions.filter((item) => item.id !== session.id), session].sort(newestFirst);
}

/** Adds a further page, skipping any session already listed (the list may have shifted between requests). */
export function appendPage(sessions: ChatSession[], page: ChatSession[]): ChatSession[] {
  const known = new Set(sessions.map((session) => session.id));
  return [...sessions, ...page.filter((session) => !known.has(session.id))];
}
