import {useEffect, useCallback, useMemo, useReducer, useRef, type ReactNode} from 'react';
import type {Target} from '@/features/versions/target';
import {useSessions} from '@/features/sessions/sessions-context';
import {answerConfirmation, askQuestion, errorMessage, isAbort, listMessages, type ConfirmationAnswer} from '@/lib/api';
import {ChatContext} from './chat-context';
import type {ChatMessage} from './conversation';
import {conversationsReducer, NEW_CONVERSATION} from './conversation-store';
import {useOrgId} from '@/features/organizations/organization-context';

/**
 * Every conversation opened in this visit. The backend owns the history: each question is sent with its session id
 * (none for a new conversation, which the backend then creates), and saved sessions are loaded from the backend.
 */
export function ChatProvider({children}: {children: ReactNode}) {
  const [conversations, dispatch] = useReducer(conversationsReducer, {});
  const orgId = useOrgId();
  const setTarget = useCallback((key: string, target: Target) => dispatch({type: 'target-changed', key, target}), []);
  const {refresh: refreshSessions} = useSessions();
  // Conversations with a question on its way, so one cannot be sent twice.
  const sending = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const active = sending.current;
    return () => active.forEach((controller) => controller.abort());
  }, [orgId]);
  const stop = useCallback((key: string) => sending.current.get(key)?.abort(), []);

  const load = useCallback(async (key: string, signal: AbortSignal) => {
    try {
      const stored = await listMessages(orgId, key, signal);
      const messages: ChatMessage[] = stored.map(({id, role, content, citations, retrieval}) => ({id, role, content, citations, retrieval}));
      dispatch({type: 'loaded', key, messages});
    } catch (error) {
      if (!isAbort(error)) dispatch({type: 'load-failed', key, error: errorMessage(error)});
    }
  }, [orgId]);

  const send = useCallback(
    async (key: string, text: string, target: Target) => {
      const question = text.trim();
      if (!question || sending.current.has(key)) return null;
      const controller = new AbortController();
      sending.current.set(key, controller);
      const asked: ChatMessage = {id: crypto.randomUUID(), role: 'user', content: question, citations: []};
      dispatch({type: 'send-started', key, message: asked});
      try {
        const result = await askQuestion(orgId, question, key === NEW_CONVERSATION ? null : key, target, controller.signal,
          (activity) => dispatch({type: 'progress', key, activity}));
        const answer: ChatMessage = {id: result.messageId, role: 'assistant', content: result.answer, citations: result.citations, retrieval: result.retrieval};
        dispatch({type: 'send-succeeded', key, sessionId: result.sessionId, answer});
        // The session is new, or has moved to the top of the list.
        refreshSessions();
        return result.sessionId;
      } catch (error) {
        dispatch({type: 'send-failed', key, messageId: asked.id, error: isAbort(error) ? null : errorMessage(error)});
        return null;
      } finally {
        sending.current.delete(key);
      }
    },
    [orgId, refreshSessions],
  );

  const confirm = useCallback(async (key: string, messageId: string, answer: ConfirmationAnswer) => {
    try {
      dispatch({type: 'confirmation-changed', key, messageId, confirmation: await answerConfirmation(orgId, messageId, answer)});
    } catch (error) {
      // Show how it stands on the server: it may have expired or been answered in another tab.
      const stored = await listMessages(orgId, key).catch(() => []);
      const confirmation = stored.find(({id}) => id === messageId)?.retrieval?.confirmation;
      if (confirmation) dispatch({type: 'confirmation-changed', key, messageId, confirmation});
      throw error;
    }
  }, [orgId]);

  const setDraft = useCallback((key: string, draft: string) => dispatch({type: 'draft-changed', key, draft}), []);
  const dismissError = useCallback((key: string) => dispatch({type: 'send-error-dismissed', key}), []);
  const forget = useCallback((key: string) => dispatch({type: 'forgotten', key}), []);

  const value = useMemo(() => ({conversations, setTarget, load, setDraft, send, stop, confirm, dismissError, forget}), [conversations, setTarget, load, setDraft, send, stop, confirm, dismissError, forget]);
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>;
}
