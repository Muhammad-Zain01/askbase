export function visitorConversationPath(conversationId: string, exchangeId?: string) {
  const path = `/visitors/conversations/${encodeURIComponent(conversationId)}`;
  return exchangeId ? `${path}?exchange=${encodeURIComponent(exchangeId)}` : path;
}
