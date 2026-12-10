import {useCallback, useEffect, useMemo, useState, type ReactNode} from 'react';
import {ApiError, deleteSession, errorMessage, listSessions, renameSession, SESSIONS_PAGE_MAX, type ChatSession} from '@/lib/api';
import {SessionsContext} from './sessions-context';
import {appendPage, upsertSession} from './session-list-state';
import {useOrgId} from '@/features/organizations/organization-context';

const PAGE_SIZE = 30;

interface LoadResult {
  /** The request this result answers. */
  key: number;
  sessions: ChatSession[] | null;
  hasMore: boolean;
  error: string | null;
}

/** The saved conversations, shared by the Chat page's list and the chat itself (which refreshes it after each answer). */
export function SessionsProvider({children}: {children: ReactNode}) {
  // Each reload is a request with its own id; a refresh reloads as many conversations as are listed, so pages
  // added with "Show more" are kept.
  const orgId = useOrgId();
  const [request, setRequest] = useState({id: 0, limit: PAGE_SIZE});
  const [result, setResult] = useState<LoadResult>({key: -1, sessions: null, hasMore: false, error: null});
  const [loadingMore, setLoadingMore] = useState(false);
  const listed = result.sessions?.length ?? 0;

  useEffect(() => {
    const controller = new AbortController();
    listSessions(orgId, {limit: request.limit, offset: 0}, controller.signal).then(
      (sessions) => setResult({key: request.id, sessions, hasMore: sessions.length === request.limit, error: null}),
      (error: unknown) => {
        if (!controller.signal.aborted) setResult((previous) => ({...previous, key: request.id, error: errorMessage(error)}));
      },
    );
    return () => controller.abort();
  }, [orgId, request]);

  const refresh = useCallback(() => {
    setRequest((previous) => ({id: previous.id + 1, limit: Math.min(SESSIONS_PAGE_MAX, Math.max(PAGE_SIZE, listed))}));
  }, [listed]);

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const page = await listSessions(orgId, {limit: PAGE_SIZE, offset: listed});
      setResult((previous) => ({...previous, sessions: appendPage(previous.sessions ?? [], page), hasMore: page.length === PAGE_SIZE, error: null}));
    } catch (error) {
      setResult((previous) => ({...previous, error: errorMessage(error)}));
    } finally {
      setLoadingMore(false);
    }
  }, [orgId, listed]);

  const rename = useCallback(async (sessionId: string, title: string) => {
    const session = await renameSession(orgId, sessionId, title);
    setResult((previous) => ({...previous, sessions: upsertSession(previous.sessions ?? [], session)}));
  }, [orgId]);

  const remove = useCallback(async (sessionId: string) => {
    try {
      await deleteSession(orgId, sessionId);
    } catch (error) {
      // Already gone (deleted in another tab): the outcome the person wanted, so carry on and drop it from the list.
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
    setResult((previous) => ({...previous, sessions: (previous.sessions ?? []).filter((session) => session.id !== sessionId)}));
  }, [orgId]);

  const value = useMemo(
    () => ({
      sessions: result.sessions,
      loading: result.key !== request.id,
      error: result.error,
      hasMore: result.hasMore,
      loadingMore,
      refresh,
      loadMore,
      rename,
      remove,
    }),
    [result, request.id, loadingMore, refresh, loadMore, rename, remove],
  );
  return <SessionsContext.Provider value={value}>{children}</SessionsContext.Provider>;
}
