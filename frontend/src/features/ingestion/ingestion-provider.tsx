import {useCallback, useEffect, useMemo, useReducer, type ReactNode} from 'react';
import {useJobs} from '@/features/jobs/jobs-context';
import {errorMessage, ingestDocument} from '@/lib/api';
import {validateFile} from './file-rules';
import {IngestionContext} from './ingestion-context';
import {nextToUpload, summarize, uploadQueueReducer} from './upload-queue';
import {useOrgId} from '@/features/organizations/organization-context';

/**
 * Holds the upload queue for the whole app, so uploading carries on while the person is on another page.
 * The list lasts for this visit. Submitted jobs are tracked by the backend.
 */
export function IngestionProvider({children}: {children: ReactNode}) {
  const [items, dispatch] = useReducer(uploadQueueReducer, []);
  const next = nextToUpload(items);
  const orgId = useOrgId();
  const {reload: reloadJobs} = useJobs();

  // Send one queued file at a time. The worker handles indexing after submission.
  useEffect(() => {
    if (!next) return;
    const {id, file} = next;
    dispatch({type: 'started', id});
    ingestDocument(orgId, file).then(
      () => {
        dispatch({type: 'submitted', id});
        reloadJobs();
      },
      (error: unknown) => dispatch({type: 'failed', id, error: errorMessage(error)}),
    );
  }, [orgId, next, reloadJobs]);

  const addFiles = useCallback((files: File[]) => {
    if (!files.length) return;
    dispatch({type: 'added', items: files.map((file) => ({id: crypto.randomUUID(), file, error: validateFile(file)}))});
  }, []);
  const retry = useCallback((id: string) => dispatch({type: 'retried', id}), []);
  const remove = useCallback((id: string) => dispatch({type: 'removed', id}), []);
  const clearFinished = useCallback(() => dispatch({type: 'cleared-finished'}), []);

  const summary = useMemo(() => summarize(items), [items]);
  const value = useMemo(() => ({items, summary, addFiles, retry, remove, clearFinished}), [items, summary, addFiles, retry, remove, clearFinished]);

  return <IngestionContext.Provider value={value}>{children}</IngestionContext.Provider>;
}
