// A conversation's shape, and the text of an answer as people read it.
import type {Citation, RetrievalTrace} from '@/lib/api';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** The passages an answer is based on (assistant messages only). */
  citations: Citation[];
  activity?: import('@/lib/api/agent-stream').Activity[];
  retrieval?: RetrievalTrace;
}

export function hasIndexedPassages(message: ChatMessage) {
  return message.retrieval?.passages.some(passage => (passage.kind ?? 'indexed') === 'indexed') ?? false;
}

/** From backend/app/schemas/rag.py (ChatRequest). */
export const MAX_QUESTION_LENGTH = 1000;

/**
 * An answer without its [n] citation markers: the sources are listed with it instead. The model still cites inline,
 * because the server checks each marker (`answer_response` in backend/app/services/agent_service.py), and like the server
 * this leaves years such as [2024] and Markdown links alone.
 */
export function withoutMarkers(content: string): string {
  return content.replace(/[ \t]*\[(\d{1,8})\](?!\()/g, (marker, digits: string) => (Number(digits) >= 1000 && Number(digits) <= 2999 ? marker : ''));
}
