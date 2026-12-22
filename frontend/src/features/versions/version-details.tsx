import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {channelPath} from '@/features/channels/channel-path';
import type {Channel, Version} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {Card, CardHeader} from '@/ui/card';

/** Everything a version froze apart from its tools, and the channels that answer from it. */
export function VersionDetails({version, channels}: {version: Version; /** Left out for members, who cannot list channels. */ channels?: Channel[]}) {
  const {settings} = version;
  const serving = channels?.filter((channel) => channel.version === version.number);
  return (
    <Card>
      <CardHeader title="Details" info="These settings and the saved knowledge never change. Only the name and note can." />
      <dl className="grid gap-x-8 gap-y-5 p-(--pad) sm:grid-cols-2 xl:grid-cols-4">
        <Fact label="Knowledge">
          {pluralize(version.passageCount, 'passage')}
          {version.snapshot === version.number ? null : <span className="text-muted"> · from #{version.snapshot}</span>}
        </Fact>
        <Fact label="Chat model"><code className="font-mono text-xs">{settings.chatModel}</code></Fact>
        <Fact label="Embedding model"><code className="font-mono text-xs">{settings.embeddingModel}</code></Fact>
        <Fact label="Passages per search">{settings.topK}</Fact>
        <Fact label="Passage size">{pluralize(settings.chunkSize, 'character')}, {settings.chunkOverlap.toLocaleString('en-US')} overlap</Fact>
        {serving && (
          <Fact label="Used by">
            {serving.length === 0 ? <span className="text-muted">No channels</span> : serving.map((channel, index) => (
              <span key={channel.id}>
                {index > 0 && ', '}
                <Link to={channelPath(channel.id)} className="focus-ring text-link rounded-sm">{channel.name}</Link>
                {channel.enabled ? null : <span className="text-muted"> (off)</span>}
              </span>
            ))}
          </Fact>
        )}
        {version.note && <Fact label="Note" wide>{version.note}</Fact>}
        <Fact label="Instructions" wide>
          {settings.instructions ? <span className="whitespace-pre-wrap">{settings.instructions}</span> : <span className="text-muted">No additional instructions</span>}
        </Fact>
      </dl>
    </Card>
  );
}

function Fact({label, wide, children}: {label: string; wide?: boolean; children: ReactNode}) {
  return (
    <div className={wide ? 'min-w-0 sm:col-span-full' : 'min-w-0'}>
      <dt className="mb-1 text-xs text-muted">{label}</dt>
      <dd className="max-w-3xl text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}
