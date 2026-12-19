// A conversation's shape, and turning an answer's [n] markers into links to its passages.
import type {Citation, RetrievalTrace} from '@/lib/api';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** The passages an answer is based on (assistant messages only). */
  citations: Citation[];
  review?: import('@/lib/api/review').Review;
  activity?: import('@/lib/api/agent-stream').Activity[];
  retrieval?: RetrievalTrace;
}

export function hasIndexedPassages(message: ChatMessage) {
  return message.retrieval?.passages.some(passage => (passage.kind ?? 'indexed') === 'indexed') ?? false;
}

/** From backend/app/schemas/rag.py (ChatRequest). */
export const MAX_QUESTION_LENGTH = 1000;

/**
 * Splits an answer into text and the citations its [n] markers point to, so the markers can link to their passages.
 * A marker with no matching citation stays as plain text.
 */
export function splitCitationMarkers(content: string, citations: Citation[]): (string | Citation)[] {
  const byId = new Map(citations.map((citation) => [citation.id, citation]));
  const parts: (string | Citation)[] = [];
  let last = 0;
  for (const match of content.matchAll(/\[(\d+)\](?!\()/g)) {
    const citation = byId.get(Number(match[1]));
    if (!citation) continue;
    if (match.index > last) parts.push(content.slice(last, match.index));
    parts.push(citation);
    last = match.index + match[0].length;
  }
  if (last < content.length) parts.push(content.slice(last));
  return parts;
}
