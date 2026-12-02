import {createContext, useContext} from 'react';
import type {UploadItem, UploadSummary} from './upload-queue';

export interface IngestionValue {
  items: UploadItem[];
  summary: UploadSummary;
  /** Checks the files and queues the valid ones for indexing. */
  addFiles: (files: File[]) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
  clearFinished: () => void;
}

export const IngestionContext = createContext<IngestionValue | null>(null);

export function useIngestion(): IngestionValue {
  const value = useContext(IngestionContext);
  if (!value) throw new Error('useIngestion must be used inside <IngestionProvider>.');
  return value;
}
