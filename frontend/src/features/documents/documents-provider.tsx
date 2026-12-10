import {useCallback, useEffect, useMemo, useState, type ReactNode} from 'react';
import {useJobs} from '@/features/jobs/jobs-context';
import {ApiError, deleteDocument, errorMessage, listDocuments, type DocumentRecord} from '@/lib/api';
import {isWebsiteActive, listWebsites} from '@/lib/api/sources';
import {useResource} from '@/lib/use-resource';
import {DocumentsContext} from './documents-context';
import {summarizeLibrary} from './library';
import {useOrgId} from '@/features/organizations/organization-context';

/** How often to check again while the backend reports a document as processing (from another tab, for example). */
const POLL_MS = 3000;

interface LoadResult {
  /** The request this result answers. */
  key: string;
  documents: DocumentRecord[] | null;
  error: string | null;
}

/**
 * The stored documents from the backend, shared by every page. Loaded on start, again whenever an upload on this page
 * changes status, on request, and every few seconds while a document is still processing.
 */
export function DocumentsProvider({children}: {children: ReactNode}) {
  const orgId = useOrgId();
  const [reloads, setReloads] = useState(0);
  const [result, setResult] = useState<LoadResult>({key: '', documents: null, error: null});
  const {data: jobs} = useJobs();
  const uploadActivity = jobs?.filter((job) => job.kind === 'ingest_file').map((job) => `${job.id}:${job.status}`).join('|') ?? '';
  const crawlActivity = jobs?.filter((job) => job.kind === 'ingest_website').map((job) => `${job.id}:${job.status}`).join('|') ?? '';
  const websites = useResource(`websites:${crawlActivity}`, (signal) => listWebsites(orgId, signal), (sources) => sources?.some(isWebsiteActive) ? 1500 : null, {keepPrevious: true});
  const websiteActivity = websites.data?.map((source) => `${source.id}:${source.indexed_count}:${source.status}`).join('|') ?? '';
  const key = `${uploadActivity}#${websiteActivity}#${reloads}`;

  useEffect(() => {
    // A newer request aborts this one, so an older, slower response never overwrites a newer list.
    const controller = new AbortController();
    listDocuments(orgId, controller.signal).then(
      (documents) => {
        if (!controller.signal.aborted) setResult({key, documents, error: null});
      },
      (error: unknown) => {
        // Keep showing the last good list alongside the error.
        if (!controller.signal.aborted) setResult((previous) => ({key, documents: previous.documents, error: errorMessage(error)}));
      },
    );
    return () => controller.abort();
  }, [orgId, key]);

  const refresh = useCallback(() => setReloads((count) => count + 1), []);
  const removeDocument = useCallback(async (id: string) => {
    try {
      await deleteDocument(orgId, id);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) {
        refresh();
        throw error;
      }
    }
    setResult((current) => ({...current, documents: current.documents?.filter((document) => document.id !== id) ?? null}));
    refresh();
  }, [orgId, refresh]);
  const summary = useMemo(() => summarizeLibrary(result.documents ?? []), [result.documents]);

  useEffect(() => {
    if (summary.processing === 0) return;
    const timer = window.setInterval(refresh, POLL_MS);
    return () => window.clearInterval(timer);
  }, [summary.processing, refresh]);

  const loading = result.key !== key;
  const value = useMemo(
    () => ({documents: result.documents, summary, loading, error: result.error, refresh, removeDocument, websites}),
    [result.documents, result.error, summary, loading, refresh, removeDocument, websites],
  );
  return <DocumentsContext.Provider value={value}>{children}</DocumentsContext.Provider>;
}
