import type {ReactNode} from 'react';
import {formatDateTime, pluralize} from '@/lib/format';
import type {Release} from '@/lib/api/releases';
import {Badge} from '@/ui/badge';
import {cn} from '@/lib/cn';

function Stat({label, className, children}: {label: string; className?: string; children: ReactNode}) {
  return (
    <div className={cn('min-w-0 px-(--pad) py-2.5', className)}>
      <dt className="mb-1 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </div>
  );
}

/** The release visitors are answered from right now, as one strip of facts split by rules. */
export function LiveSummary({release}: {release: Release}) {
  const {settings} = release;
  return (
    <dl aria-label="Live release" className="grid grid-cols-2 divide-x divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))_auto] sm:divide-y-0">
      <Stat label="Live release" className="col-span-2 sm:col-span-1">
        <span className="flex items-center gap-2">
          {release.name ? <span className="truncate font-semibold" title={release.name}>{release.name}</span> : null}
          <span className={release.name ? 'text-xs text-muted' : 'text-lg font-semibold tabular-nums'}>#{release.number}</span>
          <Badge tone="success" dot>Live</Badge>
        </span>
      </Stat>
      <Stat label="Published">
        <span className="text-sm tabular-nums">{formatDateTime(release.createdAt)}</span>
      </Stat>
      <Stat label="Chat model">
        <span className="font-mono text-xs" title={settings.chatModel}>{settings.chatModel}</span>
      </Stat>
      <Stat label="Embedding model">
        <span className="font-mono text-xs" title={settings.embeddingModel}>{settings.embeddingModel}</span>
      </Stat>
      <Stat label="Passages">
        <span className="text-lg font-semibold tabular-nums" title={pluralize(release.passageCount, 'passage')}>{release.passageCount.toLocaleString('en-US')}</span>
      </Stat>
    </dl>
  );
}
