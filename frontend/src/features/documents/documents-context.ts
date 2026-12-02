import {createContext, useContext} from 'react';
import type {DocumentRecord} from '@/lib/api';
import type {WebsiteSource} from '@/lib/api/sources';
import type {Resource} from '@/lib/use-resource';
import type {LibrarySummary} from './library';

export interface DocumentsValue {
  /** Every stored document, newest first; null until the first load finishes. */
  documents: DocumentRecord[] | null;
  summary: LibrarySummary;
  loading: boolean;
  error: string | null;
  /** Loads the list again. */
  refresh: () => void;
  removeDocument: (id: string) => Promise<void>;
  websites: Resource<WebsiteSource[]>;
}

export const DocumentsContext = createContext<DocumentsValue | null>(null);

export function useDocuments(): DocumentsValue {
  const value = useContext(DocumentsContext);
  if (!value) throw new Error('useDocuments must be used inside <DocumentsProvider>.');
  return value;
}
