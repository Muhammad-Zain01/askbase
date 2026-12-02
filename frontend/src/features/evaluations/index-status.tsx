import {Database} from 'lucide-react';
import type {AppSettings} from '@/lib/api/settings';
import type {IndexInfo} from '@/lib/api/evaluations';
import {pluralize} from '@/lib/format';
import {Alert} from '@/ui/alert';

const label = (size: number | null, overlap: number | null) => `${size} characters, ${overlap} overlap`;

/**
 * How the selected document is indexed right now, next to the chunk settings saved in Settings. They can differ:
 * saving a new chunk size only affects documents uploaded afterwards, so a score change after re-chunking needs the
 * document to be uploaded again first.
 */
export function IndexStatus({info, saved}: {info: IndexInfo; saved: Pick<AppSettings, 'chunkSize' | 'chunkOverlap'> | undefined}) {
  const known = info.chunk_settings.filter((entry) => entry.chunk_size !== null);
  const savedLabel = saved ? label(saved.chunkSize, saved.chunkOverlap) : null;
  const differs = !!savedLabel && known.some((entry) => label(entry.chunk_size, entry.chunk_overlap) !== savedLabel);

  return (
    <div className="space-y-2 text-sm">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Database className="size-4 shrink-0 text-muted" aria-hidden />
        <span className="font-medium">{pluralize(info.chunks, 'passage')} indexed</span>
        <span className="text-muted">
          {known.length ? `with ${known.map((entry) => label(entry.chunk_size, entry.chunk_overlap)).join(' and ')}` : 'with unknown chunk settings'}
        </span>
      </p>
      {info.legacy ? (
        <Alert tone="info" className="text-xs">
          {known.length ? 'Some of this document’s passages were' : 'This document was'} indexed before chunk settings were recorded, so their real chunking is unknown.
          Upload it again on the Ingestion page to record it.
        </Alert>
      ) : null}
      {differs ? (
        <Alert tone="warning" title="Saved chunk settings differ from this index" className="text-xs">
          Settings are saved as {savedLabel}, but this document is indexed as described above. Saved settings only apply when you upload a document, so the index
          you test is the one shown here.
        </Alert>
      ) : null}
    </div>
  );
}
