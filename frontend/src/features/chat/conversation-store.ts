// Every conversation open in this visit, keyed by session id, with NEW_CONVERSATION for one not yet saved.
// Pure state, so it is tested without React. Each conversation keeps its own draft, answer in progress and error,
// so switching sessions while an answer is on its way loses nothing.
import {DRAFT, type Target} from '@/features/versions/target';
import type {Confirmation} from '@/lib/api';
import type {ChatMessage} from './conversation';

/** The key for the conversation that has no session yet; the backend creates one with its first question. */
export const NEW_CONVERSATION = 'new';

export type MessagesStatus = 'loading' | 'ready' | 'error';

export interface Conversation {
  status: MessagesStatus;
  target: Target;
  /** Why the saved messages could not be loaded. */
  loadError: string | null;
  messages: ChatMessage[];
  draft: string;
  /** True while waiting for an answer. */
  pending: boolean;
  activity?: ChatMessage['activity'];
  /** Why the last question failed. */
  sendError: string | null;
}

export type Conversations = Readonly<Record<string, Conversation>>;

export type ConversationAction =
  | {type: 'loaded'; key: string; messages: ChatMessage[]}
  | {type: 'load-failed'; key: string; error: string}
  /** Forgets a conversation, so it is loaded again the next time it is shown. */
  | {type: 'forgotten'; key: string}
  | {type: 'target-changed'; key: string; target: Target}
  | {type: 'draft-changed'; key: string; draft: string}
  | {type: 'progress'; key: string; activity: ChatMessage['activity']}
  | {type: 'confirmation-changed'; key: string; messageId: string; confirmation: Confirmation}
  | {type: 'send-started'; key: string; message: ChatMessage}
  /** `sessionId` is where the conversation lives now: a new conversation moves to the session the backend created. */
  | {type: 'send-succeeded'; key: string; sessionId: string; answer: ChatMessage}
  | {type: 'send-failed'; key: string; messageId: string; error: string | null}
  | {type: 'send-error-dismissed'; key: string};

export const EMPTY_CONVERSATION: Conversation = {target: DRAFT, status: 'ready', loadError: null, messages: [], draft: '', pending: false, sendError: null};
export const LOADING_CONVERSATION: Conversation = {...EMPTY_CONVERSATION, status: 'loading'};

/** What to show for a key: a saved session not loaded yet is loading; the new conversation starts empty. */
export function conversationFor(conversations: Conversations, key: string): Conversation {
  return conversations[key] ?? (key === NEW_CONVERSATION ? EMPTY_CONVERSATION : LOADING_CONVERSATION);
}

function change(conversations: Conversations, key: string, update: (conversation: Conversation) => Conversation): Conversations {
  return {...conversations, [key]: update(conversationFor(conversations, key))};
}

export function conversationsReducer(conversations: Conversations, action: ConversationAction): Conversations {
  switch (action.type) {
    case 'loaded': {
      const trace = action.messages.findLast(message => message.role === 'assistant')?.retrieval;
      const target = trace?.requested_target ?? trace?.target ?? DRAFT;
      return change(conversations, action.key, (current) => ({...current, target, status: 'ready', loadError: null, messages: action.messages}));
    }
    case 'target-changed':
      return change(conversations, action.key, (current) => ({...current, target: action.target, sendError: null}));
    case 'load-failed':
      return change(conversations, action.key, (current) => ({...current, status: 'error', loadError: action.error}));
    case 'forgotten': {
      const rest = {...conversations};
      delete rest[action.key];
      return rest;
    }
    case 'draft-changed':
      return change(conversations, action.key, (current) => ({...current, draft: action.draft, sendError: null}));
    case 'progress':
      return change(conversations, action.key, (current) => ({...current, activity: action.activity}));
    case 'confirmation-changed':
      return change(conversations, action.key, (current) => ({
        ...current,
        messages: current.messages.map((message) => message.id === action.messageId && message.retrieval
          ? {...message, retrieval: {...message.retrieval, confirmation: action.confirmation}} : message),
      }));
    case 'send-started':
      return change(conversations, action.key, (current) => ({
        ...current,
        messages: [...current.messages, action.message],
        draft: '',
        pending: true,
        activity: undefined,
        sendError: null,
      }));
    case 'send-succeeded': {
      const current = conversationFor(conversations, action.key);
      const answered: Conversation = {...current, messages: [...current.messages, action.answer], pending: false};
      if (action.key === action.sessionId) return {...conversations, [action.key]: answered};
      // A new conversation is now a saved session: move it there, and start the next new one empty.
      const rest = {...conversations, [action.sessionId]: answered};
      delete rest[action.key];
      return rest;
    }
    case 'send-failed':
      // Take the question back out of the conversation and put it back in the box, so it can be sent again as is.
      return change(conversations, action.key, (current) => {
        const question = current.messages.find((message) => message.id === action.messageId)?.content ?? '';
        return {
          ...current,
          messages: current.messages.filter((message) => message.id !== action.messageId),
          draft: current.draft || question,
          pending: false,
          sendError: action.error,
        };
      });
    case 'send-error-dismissed':
      return change(conversations, action.key, (current) => ({...current, sendError: null}));
  }
}
