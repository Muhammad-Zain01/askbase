import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {ChannelIcon} from '@/features/channels/channel-icon';
import {useIsAdmin} from '@/features/organizations/organization-context';
import type {Exchange} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Tile} from '@/ui/tile';
import {conversationFacts} from './conversation-facts';
import {CHANNEL_LABEL, channelLabel} from './exchange-labels';

const time = (iso: string) => <time dateTime={iso}>{formatDateTime(iso)}</time>;

/** The channel a conversation came through and the few facts that hold for all of it. */
export function ConversationSummary({exchanges}: {exchanges: Exchange[]}) {
  const admin = useIsAdmin();
  const first = exchanges[0];
  const last = exchanges.at(-1);
  if (!first || !last) return null;
  const {versions, keys, unanswered, helpful, unhelpful} = conversationFacts(exchanges);
  const name = channelLabel(first);
  const kind = CHANNEL_LABEL[first.channelKind];
  const facts: {label: string; value: ReactNode}[] = [
    {label: 'Channel', value: (
      <span className="flex items-center gap-2">
        <ChannelIcon kind={first.channelKind} size="sm" />
        <span className="min-w-0 wrap-anywhere">
          {admin && first.channelId ? <Link to={`/channels/${first.channelId}`} className="text-link focus-ring rounded-sm">{name}</Link> : name}
          {first.channelName && first.channelName !== kind ? <span className="text-muted"> · {kind}</span> : null}
        </span>
      </span>
    )},
    {label: 'Started', value: time(first.createdAt)},
  ];
  if (last !== first) facts.push({label: 'Last message', value: time(last.createdAt)});
  facts.push({label: 'Messages', value: exchanges.length}, {label: versions.length === 1 ? 'Version' : 'Versions', value: versions.join(', ')});
  if (keys.length) facts.push({label: keys.length === 1 ? 'API key' : 'API keys', value: keys.join(', ')});
  if (unanswered) facts.push({label: 'Unanswered', value: unanswered});
  if (helpful || unhelpful) facts.push({label: 'Feedback', value: [helpful && `${helpful} helpful`, unhelpful && `${unhelpful} not helpful`].filter(Boolean).join(', ')});
  return (
    <Tile>
      <dl aria-label="Conversation details" className="flex flex-wrap gap-x-10 gap-y-4 text-sm tabular-nums">
      {facts.map(({label, value}) => (
        <div key={label} className="min-w-0">
          <dt className="text-2xs text-muted">{label}</dt>
          <dd className="flex min-h-7 items-center wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
    </Tile>
  );
}
