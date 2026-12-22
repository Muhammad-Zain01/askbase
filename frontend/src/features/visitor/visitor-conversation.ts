// The visitor's messages live in the open chat. Recent turns keep model context, and the previous answer ID
// links saved exchanges together in the organization's visitor history.
import type {ChatMessage} from '@/features/chat/conversation';
import type {VisitorAnswer, VisitorFormField} from '@/lib/api';

/** A visitor chat message. Only the latest answer's form is shown. */
export type VisitorMessage = ChatMessage & {form?: VisitorFormField[]};

export function userMessage(id: string, content: string): ChatMessage {
  return {id, role: 'user', content, citations: []};
}

/** The message for an answer. It takes the answer's id, which is what a rating refers to. */
export function answerMessage(answer: VisitorAnswer): VisitorMessage {
  return {id: answer.id, role: 'assistant', content: answer.answer, citations: answer.citations, ...(answer.activity ? {activity: answer.activity} : {}), ...(answer.form ? {form: answer.form} : {})};
}
