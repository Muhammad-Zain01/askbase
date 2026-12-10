import {useCallback, useEffect, useState} from 'react';
import {errorMessage, getSettings, updateSettings, type AppSettings, type SettingsChanges} from '@/lib/api';
import {useOrgId} from '@/features/organizations/organization-context';

type LoadState = {status: 'loading'} | {status: 'loaded'; settings: AppSettings} | {status: 'error'; message: string};

/** The saved settings: loaded when the page opens, replaced by the backend's answer after each save. */
export function useAppSettings() {
  const orgId = useOrgId();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{attempt: number; state: LoadState} | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getSettings(orgId, controller.signal).then(
      (settings) => setResult({attempt, state: {status: 'loaded', settings}}),
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({attempt, state: {status: 'error', message: errorMessage(error)}});
      },
    );
    return () => controller.abort();
  }, [orgId, attempt]);

  /** Saves the changes. Throws an ApiError the form shows. */
  const save = useCallback(async (changes: SettingsChanges) => {
    const settings = await updateSettings(orgId, changes);
    setResult((previous) => ({attempt: previous?.attempt ?? 0, state: {status: 'loaded', settings}}));
    return settings;
  }, [orgId]);

  const state: LoadState = result?.attempt === attempt ? result.state : {status: 'loading'};
  return {state, save, retry: () => setAttempt((count) => count + 1)};
}
