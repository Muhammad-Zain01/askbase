import {useCallback, useEffect, useRef, useState} from 'react';
import {errorMessage, isAbort} from '@/lib/api';

interface Entry<T> {
  key: string;
  revision: number;
  data?: T;
  error?: string;
}

export interface Resource<T> {
  /** The latest data for the current key. It stays in place while a refresh is under way. */
  data: T | undefined;
  /** Why the latest load failed. Cleared by the next success, and the last good data stays in `data`. */
  error: string | undefined;
  /** True until the first answer arrives (for the current key, or for any key when `keepPrevious` is on). */
  loading: boolean;
  /** True while `keepPrevious` data from an earlier key is still shown and the current key is loading. */
  stale: boolean;
  /** A manual reload or poll is pending while the last settled value is still shown. */
  refreshing: boolean;
  reload: () => void;
}

/**
 * Loads something from the backend and keeps it fresh.
 *
 * - `key` says what is wanted (a document id, a run id...). When it changes the old data is dropped and the new data
 *   is loaded; `null` means "nothing to load yet".
 * - `poll` is asked after each answer how many milliseconds to wait before asking again, or null to stop. Pass a
 *   function that returns a number only while something is still in progress, so an idle page makes no requests.
 * - With `keepPrevious`, the data for the old key stays on screen while the new key loads (a table whose filter just
 *   changed), instead of going blank. `stale` says when that is the case.
 * - A request still on its way when the key changes (or the screen closes) is cancelled, so a slow, older answer can
 *   never replace a newer one.
 */
export function useResource<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  poll?: (data: T | undefined) => number | null,
  options: {keepPrevious?: boolean} = {},
): Resource<T> {
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const [entry, setEntry] = useState<Entry<T> | null>(null);

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    loader.current(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setEntry({key, revision: reloads, data}); },
      (error: unknown) => {
        if (controller.signal.aborted || isAbort(error)) return;
        setEntry((previous) => ({key, revision: reloads, data: previous?.key === key ? previous.data : undefined, error: errorMessage(error)}));
      },
    );
    return () => controller.abort();
  }, [key, reloads]);

  const current = key !== null && entry?.key === key ? entry : null;
  const shown = current ?? (options.keepPrevious && key !== null ? entry : null);
  // Start the next delay only after this request settles. A slow response must
  // never be cancelled by the timer that is supposed to follow it.
  const interval = poll && current?.revision === reloads ? poll(current.data) : null;
  useEffect(() => {
    if (!interval) return;
    const timer = window.setTimeout(reload, interval);
    return () => window.clearTimeout(timer);
  }, [interval, reload]);

  return {
    data: shown?.data,
    error: current?.error,
    loading: key !== null && shown === null,
    refreshing: current !== null && current.revision !== reloads,
    stale: key !== null && current === null && shown !== null,
    reload,
  };
}
