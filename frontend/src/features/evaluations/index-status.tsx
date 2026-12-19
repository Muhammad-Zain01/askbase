import {Database} from 'lucide-react';
import type {AppSettings} from '@/lib/api/settings';
import type {IndexInfo} from '@/lib/api/evaluations';
import {pluralize} from '@/lib/format';
import {InfoTip} from '@/ui/info-tip';
import {Alert} from '@/ui/alert';

const label = (size: number, overlap: number) => `${size} characters, ${overlap} overlap`;

/**
 * How the selected document is indexed right now, next to the chunk settings saved in Settings. They differ while the
 * documents are still being indexed again after a settings change.
 */
export function IndexStatus({info, saved}: {info: IndexInfo; saved: Pick<AppSettings, 'chunkSize' | 'chunkOverlap'> | undefined}) {
  const savedLabel = saved ? label(saved.chunkSize, saved.chunkOverlap) : null;
  const differs = !!savedLabel && info.chunk_settings.some((entry) => label(entry.chunk_size, entry.chunk_overlap) !== savedLabel);

  return (
    <div className="space-y-2 text-xs">
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <Database className="size-3.5 shrink-0 text-muted" aria-hidden />
        <span className="font-medium tabular-nums">{pluralize(info.chunks, 'passage')} indexed</span>
        {info.chunk_settings.length ? <span className="text-muted">with {info.chunk_settings.map((entry) => label(entry.chunk_size, entry.chunk_overlap)).join(' and ')}</span> : null}
        <InfoTip label="Indexed passages">A passage is a searchable piece of text. Larger passages keep more context. Overlap repeats text at the edges so a sentence can still make sense across a split.</InfoTip>
      </p>
      {differs ? (
        <Alert tone="warning" title="Saved chunk settings differ from this index" className="text-xs">
          Settings are saved as {savedLabel}, but this document is still indexed as described above. Documents are indexed again in the background (see
          Jobs), so until that finishes the index you test is the one shown here.
        </Alert>
      ) : null}
    </div>
  );
}
