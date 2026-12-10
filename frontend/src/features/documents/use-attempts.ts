import {useEffect, useState} from 'react';
import {errorMessage, listAttempts, type IngestionAttempt} from '@/lib/api';
import {useOrgId} from '@/features/organizations/organization-context';

type AttemptsState = {status: 'loading'} | {status: 'loaded'; attempts: IngestionAttempt[]} | {status: 'error'; message: string};

/**
 * The indexing attempts for one document. Loads again when `version` changes (pass the document's `updatedAt`, which
 * moves with every attempt). A result only counts for the request it answers, so a stale one is never shown.
 */
export function useAttempts(documentId: string, version: string) {
  const orgId = useOrgId();
  const [retries, setRetries] = useState(0);
  const key = `${documentId}|${version}|${retries}`;
  const [result, setResult] = useState<{key: string; state: AttemptsState} | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listAttempts(orgId, documentId, controller.signal).then(
      (attempts) => setResult({key, state: {status: 'loaded', attempts}}),
      (error: unknown) => {
        if (!controller.signal.aborted) setResult({key, state: {status: 'error', message: errorMessage(error)}});
      },
    );
    return () => controller.abort();
  }, [orgId, documentId, key]);

  const state: AttemptsState = result?.key === key ? result.state : {status: 'loading'};
  return {state, retry: () => setRetries((count) => count + 1)};
}
