// The visitor's messages live in the open chat. Recent turns keep model context, and the previous answer ID
// links saved exchanges together in the organization's visitor history.
import type {ChatMessage} from '@/features/chat/conversation';
import type {VisitorAnswer, VisitorTurn} from '@/lib/api';

/** The backend accepts this many earlier messages with a question (backend/app/schemas/assistant.py). */
export const HISTORY_LIMIT = 8;
const MAX_TURN_LENGTH = 4000;

/** The most recent messages, as the backend expects them. */
export function historyFor(messages: ChatMessage[]): VisitorTurn[] {
  return messages.slice(-HISTORY_LIMIT).map((message) => ({role: message.role, content: message.content.slice(0, MAX_TURN_LENGTH)}));
}

export function userMessage(id: string, content: string): ChatMessage {
  return {id, role: 'user', content, citations: []};
}

/** The message for an answer. It takes the answer's id, which is what a rating refers to. */
export function answerMessage(answer: VisitorAnswer): ChatMessage {
  return {id: answer.id, role: 'assistant', content: answer.answer, citations: answer.citations, ...(answer.activity ? {activity: answer.activity} : {})};
}
