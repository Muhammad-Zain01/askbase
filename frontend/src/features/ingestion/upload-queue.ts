// The list of files added on the Ingestion page and where each one is. Pure state, so it is tested without React.
// Files are uploaded one at a time, in the order they were added.

export type UploadStatus = 'queued' | 'uploading' | 'submitted' | 'failed' | 'rejected';

export interface UploadItem {
  id: string;
  file: File;
  status: UploadStatus;
  /** Why it failed (backend) or was rejected (checked in the browser before upload). */
  error?: string;
}

export type UploadAction =
  | {type: 'added'; items: {id: string; file: File; error: string | null}[]}
  | {type: 'started'; id: string}
  | {type: 'submitted'; id: string}
  | {type: 'failed'; id: string; error: string}
  | {type: 'retried'; id: string}
  | {type: 'removed'; id: string}
  | {type: 'cleared-finished'};

const update = (items: UploadItem[], id: string, change: (item: UploadItem) => UploadItem) => items.map((item) => (item.id === id ? change(item) : item));

export function uploadQueueReducer(items: UploadItem[], action: UploadAction): UploadItem[] {
  switch (action.type) {
    case 'added':
      return [
        ...items,
        ...action.items.map(({id, file, error}): UploadItem => (error ? {id, file, status: 'rejected', error} : {id, file, status: 'queued'})),
      ];
    case 'started':
      return update(items, action.id, (item) => ({...item, status: 'uploading', error: undefined}));
    case 'submitted':
      return update(items, action.id, (item) => ({...item, status: 'submitted'}));
    case 'failed':
      return update(items, action.id, (item) => ({...item, status: 'failed', error: action.error}));
    case 'retried':
      return update(items, action.id, (item) => (item.status === 'failed' ? {...item, status: 'queued', error: undefined} : item));
    case 'removed':
      // A file being submitted cannot be taken back: the request is already with the backend.
      return items.filter((item) => item.id !== action.id || item.status === 'uploading');
    case 'cleared-finished':
      return items.filter((item) => item.status === 'queued' || item.status === 'uploading');
  }
}

/** The next file to upload, or null while one is in progress or nothing is waiting. */
export function nextToUpload(items: UploadItem[]): UploadItem | null {
  if (items.some((item) => item.status === 'uploading')) return null;
  return items.find((item) => item.status === 'queued') ?? null;
}

export interface UploadSummary {
  submitted: number;
  pending: number;
  problems: number;
}

export function summarize(items: UploadItem[]): UploadSummary {
  const summary: UploadSummary = {submitted: 0, pending: 0, problems: 0};
  for (const item of items) {
    if (item.status === 'submitted') {
      summary.submitted += 1;
    } else if (item.status === 'queued' || item.status === 'uploading') {
      summary.pending += 1;
    } else {
      summary.problems += 1;
    }
  }
  return summary;
}
