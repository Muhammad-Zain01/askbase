import {Radio, Sparkles, TextQuote, TextSearch} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {channelPath} from '@/features/channels/channel-path';
import type {Channel, Version} from '@/lib/api';
import {pluralize} from '@/lib/format';
import {FactGrid, FactTile, Tile, TileHeader} from '@/ui/tile';

/** Everything a version froze apart from its tools, and the channels that answer from it. */
export function VersionDetails({version, channels}: {version: Version; /** Left out for members, who cannot list channels. */ channels?: Channel[]}) {
  const {settings} = version;
  const serving = channels?.filter((channel) => channel.version === version.number);
  return (
    <>
      <FactGrid aria-label="Version at a glance" className={serving ? undefined : '@4xl:grid-cols-3'}>
        <FactTile lead icon={<TextQuote />} label="Passages">
          {version.passageCount.toLocaleString('en-US')}
          {version.snapshot === version.number ? null : <span className="font-medium opacity-60"> from #{version.snapshot}</span>}
        </FactTile>
        <FactTile icon={<Sparkles />} label="Chat model"><span className="line-clamp-2 text-base wrap-anywhere" title={settings.chatModel}>{settings.chatModel}</span></FactTile>
        <FactTile icon={<TextSearch />} label="Passages per search">{settings.topK}</FactTile>
        {serving && (
          <FactTile icon={<Radio />} label="Used by">
            <span className="text-base wrap-anywhere">
              {serving.length === 0 ? 'No channels' : serving.map((channel, index) => (
                <span key={channel.id}>
                  {index > 0 && ', '}
                  <Link to={channelPath(channel.id)} className="focus-ring rounded-sm hover:text-primary">{channel.name}</Link>
                  {channel.enabled ? null : <span className="font-medium text-muted"> (off)</span>}
                </span>
              ))}
            </span>
          </FactTile>
        )}
      </FactGrid>
      <Tile>
        <TileHeader title="Details" info="These settings and the saved knowledge never change. Only the name and note can." />
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          <Fact label="Embedding model"><code className="font-mono text-xs">{settings.embeddingModel}</code></Fact>
          <Fact label="Passage size">{pluralize(settings.chunkSize, 'character')}, {settings.chunkOverlap.toLocaleString('en-US')} overlap</Fact>
          {version.note && <Fact label="Note" wide>{version.note}</Fact>}
          <Fact label="Instructions" wide>
            {settings.instructions ? <span className="whitespace-pre-wrap">{settings.instructions}</span> : <span className="text-muted">No additional instructions</span>}
          </Fact>
        </dl>
      </Tile>
    </>
  );
}

function Fact({label, wide, children}: {label: string; wide?: boolean; children: ReactNode}) {
  return (
    <div className={wide ? 'min-w-0 sm:col-span-full' : 'min-w-0'}>
      <dt className="mb-1 text-xs text-muted">{label}</dt>
      <dd className="max-w-3xl text-sm wrap-anywhere">{children}</dd>
    </div>
  );
}
