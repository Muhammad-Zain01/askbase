/** The Chat page's address for a conversation: /chat for a new one, /chat/<session id> for a saved one. */
export function chatPath(sessionId: string | null): string {
  return sessionId ? `/chat/${encodeURIComponent(sessionId)}` : '/chat';
}
