import {createContext, useContext} from 'react';
import type {ChatSession} from '@/lib/api';

export interface SessionsValue {
  /** Saved conversations, most recently active first; null until the first load finishes. */
  sessions: ChatSession[] | null;
  loading: boolean;
  error: string | null;
  /** True when the backend may have older conversations than those listed. */
  hasMore: boolean;
  loadingMore: boolean;
  refresh: () => void;
  loadMore: () => Promise<void>;
  /** Renames a conversation. Throws an ApiError the caller shows. */
  rename: (sessionId: string, title: string) => Promise<void>;
  /** Deletes a conversation and its messages. Throws an ApiError the caller shows. */
  remove: (sessionId: string) => Promise<void>;
}

export const SessionsContext = createContext<SessionsValue | null>(null);

export function useSessions(): SessionsValue {
  const value = useContext(SessionsContext);
  if (!value) throw new Error('useSessions must be used inside <SessionsProvider>.');
  return value;
}
