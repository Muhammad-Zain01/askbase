import type {ReactNode} from 'react';
import {formatDateTime} from '@/lib/format';
import type {Version} from '@/lib/api/versions';
import {Badge} from '@/ui/badge';

function Stat({label, children}: {label: string; children: ReactNode}) {
  return (
    <div className="min-w-0 px-(--pad) py-2.5">
      <dt className="mb-1 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 truncate">{children}</dd>
    </div>
  );
}

/** The newest version, as one strip of facts split by rules. */
export function LatestSummary({version}: {version: Version}) {
  const {settings} = version;
  return (
    <dl aria-label="Latest version" className="grid divide-y divide-border rounded-lg border border-border bg-surface sm:grid-cols-[1.2fr_1fr_1fr_1.2fr] sm:divide-x sm:divide-y-0">
      <Stat label="Latest version">
        <span className="flex items-center gap-2">
          <span className="truncate font-semibold" title={version.name}>{version.name}</span>
          <span className="text-xs text-muted">#{version.number}</span>
          <Badge tone="success" dot>Latest</Badge>
        </span>
      </Stat>
      <Stat label="Published">
        <span className="text-sm tabular-nums">{formatDateTime(version.createdAt)}</span>
      </Stat>
      <Stat label="Chat model">
        <span className="font-mono text-xs" title={settings.chatModel}>{settings.chatModel}</span>
      </Stat>
      <Stat label="Embedding model">
        <span className="font-mono text-xs" title={settings.embeddingModel}>{settings.embeddingModel}</span>
      </Stat>
    </dl>
  );
}
