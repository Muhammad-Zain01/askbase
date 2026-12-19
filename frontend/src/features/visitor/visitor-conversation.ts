// The visitor's messages live in the open chat. Recent turns keep model context, and the previous answer ID
// links saved exchanges together in the organization's visitor history.
import {reviewFor} from '@/lib/api/review';
import type {ChatMessage} from '@/features/chat/conversation';
import type {VisitorAnswer} from '@/lib/api';

export function userMessage(id: string, content: string): ChatMessage {
  return {id, role: 'user', content, citations: []};
}

/** The message for an answer. It takes the answer's id, which is what a rating refers to. */
export function answerMessage(answer: VisitorAnswer): ChatMessage {
  return {...(reviewFor(answer) ? {review: reviewFor(answer)} : {}), id: answer.id, role: 'assistant', content: answer.answer, citations: answer.citations, ...(answer.activity ? {activity: answer.activity} : {})};
}
