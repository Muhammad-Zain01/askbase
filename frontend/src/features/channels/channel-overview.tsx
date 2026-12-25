import {Clock, Gauge, Globe, KeyRound, Link2, Power, Rocket, Users} from 'lucide-react';
import type {ReactNode} from 'react';
import {Link} from 'react-router';
import type {Channel} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {FactGrid, FactTile} from '@/ui/tile';
import {hostedUrl} from './embed';
import {channelStatus} from './status';
import {ChannelSwitch} from './channel-switch';
import {useChannelToggle} from './use-channel-toggle';

function callers(channel: Channel): string | undefined {
  if (channel.kind !== 'vapi') return undefined;
  if (!channel.enabled) return 'Callers hear your paused message';
  return channel.keys.some((key) => key.lastUsedAt) ? 'Callers get answers' : 'Waiting for the first call';
}

const people = (count: number) => (count === 0 ? 'Everyone' : count === 1 ? '1 person' : `${count} people`);
const senders = (count: number) => (count === 0 ? 'Everyone' : count === 1 ? '1 sender' : `${count} senders`);
const limit = (count: number | null) => (count === null ? 'No limit' : count.toLocaleString('en-US'));

/** The one setting worth seeing first for each kind. */
function kindFact(channel: Channel): {icon: ReactNode; label: string; value: ReactNode; note?: string} {
  switch (channel.kind) {
    case 'web': return {
      icon: <Link2 />, label: 'Chat page',
      value: channel.enabled && channel.version !== null
        ? <a href={hostedUrl(channel.id)} target="_blank" rel="noopener" className="text-link">Open chat</a> : 'Not public',
    };
    case 'widget': return {icon: <Globe />, label: 'Allowed websites', value: channel.allowedOrigins.length || 'None yet'};
    case 'api': return {icon: <KeyRound />, label: 'API keys', value: channel.keys.length || 'None yet'};
    case 'vapi': return {icon: <Gauge />, label: 'Daily limit', value: limit(channel.dailyLimit), note: channel.dailyLimit === null ? undefined : 'answers in 24 hours'};
    case 'gmail': return {icon: <Users />, label: 'Answers', value: senders(channel.allowedUsers.length)};
    default: return {icon: <Users />, label: 'Answers', value: people(channel.allowedUsers.length)};
  }
}

/** What a channel is doing now, with its switch and the way to change its version. Both act at once and save nothing else. */
export function ChannelOverview({channel, onChanged, onChangeVersion}: {channel: Channel; onChanged: (channel: Channel) => void; onChangeVersion: () => void}) {
  const {pending, failure, toggle} = useChannelToggle(onChanged);
  const status = channelStatus(channel);
  const live = status.tone === 'success';
  const blocked = !channel.enabled && channel.version === null;
  const fact = kindFact(channel);
  return (
    <section aria-label="Overview" className="space-y-3.5">
      {channel.status === 'attention' && channel.error && <Alert tone="warning" title="Needs attention">{channel.error}</Alert>}
      {failure && <Alert tone="danger">{failure}</Alert>}
      <FactGrid>
        <FactTile
          lead={live}
          icon={<Power />}
          label="Status"
          note={blocked ? <><Link to="/versions" className="text-link">Publish a version</Link> first</> : callers(channel)}
          action={<ChannelSwitch channel={channel} pending={pending} onToggle={(item) => void toggle(item)} onColor={live} />}
        >
          {status.label}
        </FactTile>
        <FactTile
          icon={<Rocket />}
          label="Version"
          note={channel.version === null ? undefined : channel.versionPin === null ? 'Follows latest' : 'Pinned'}
          action={<Button variant="outline" size="xs" aria-label="Change version" disabled={channel.version === null} onClick={onChangeVersion}>Change</Button>}
        >
          {channel.version === null ? 'None yet' : `Version ${channel.version}`}
        </FactTile>
        <FactTile icon={<Clock />} label="Last activity">
          {channel.lastActivityAt ? <span className="text-base">{formatDateTime(channel.lastActivityAt)}</span> : 'None yet'}
        </FactTile>
        <FactTile icon={fact.icon} label={fact.label} note={fact.note}>{fact.value}</FactTile>
      </FactGrid>
    </section>
  );
}
