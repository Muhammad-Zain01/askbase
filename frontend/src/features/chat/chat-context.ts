import {createContext, useContext, useEffect} from 'react';
import type {Target} from '@/features/versions/target';
import type {ConfirmationAnswer} from '@/lib/api';
import {conversationFor, NEW_CONVERSATION, type Conversation, type Conversations} from './conversation-store';

export interface ChatValue {
  conversations: Conversations;
  /** What answers the next question: the draft, or a version. */
  setTarget: (key: string, target: Target) => void;
  /** Loads a saved session's messages. Cancelled through `signal`. */
  load: (key: string, signal: AbortSignal) => Promise<void>;
  setDraft: (key: string, draft: string) => void;
  /** Sends the question. Resolves to the session it now belongs to, or null if it failed. */
  stop: (key: string) => void;
  send: (key: string, question: string, target: Target) => Promise<string | null>;
  /** Answers the delete card of one message. Rejects with the reason when it did not work. */
  confirm: (key: string, messageId: string, answer: ConfirmationAnswer) => Promise<void>;
  dismissError: (key: string) => void;
  /** Forgets a conversation (after deleting it, or to load it again). */
  forget: (key: string) => void;
}

export const ChatContext = createContext<ChatValue | null>(null);

export function useChat(): ChatValue {
  const value = useContext(ChatContext);
  if (!value) throw new Error('useChat must be used inside <ChatProvider>.');
  return value;
}

/** One conversation (a session id, or NEW_CONVERSATION), loading its saved messages the first time it is shown. */
export function useConversation(key: string): Conversation {
  const {conversations, load} = useChat();
  const needsLoad = key !== NEW_CONVERSATION && conversations[key] === undefined;

  useEffect(() => {
    if (!needsLoad) return;
    const controller = new AbortController();
    void load(key, controller.signal);
    return () => controller.abort();
  }, [needsLoad, key, load]);

  return conversationFor(conversations, key);
}
