import {Link} from 'react-router';
import {ChannelIcon} from '@/features/channels/channel-icon';
import {CHANNEL_TYPES} from '@/features/channels/status';
import type {Dashboard} from '@/lib/api/dashboard';
import {Card, CardHeader} from '@/ui/card';

/** Each channel that is on and the version its visitors get. */
export function LiveChannels({serving, admin}: {serving: Dashboard['serving']; admin: boolean}) {
  return (
    <Card className="min-w-0">
      <CardHeader title="Live channels" info="Channels that are on now and the version each one answers with."
        actions={admin && <Link className="text-link text-xs" to="/channels">Manage</Link>} />
      {serving.length === 0 ? (
        <p role="status" className="px-(--pad) py-4 text-sm text-muted">No channels are on.</p>
      ) : (
        <ul aria-label="Live channels" className="max-h-96 divide-y divide-border overflow-auto">
          {serving.map((channel) => {
            const {label} = CHANNEL_TYPES[channel.kind];
            return (
              <li key={channel.id} className="flex items-center gap-3 px-(--pad) py-3 text-sm">
                <ChannelIcon kind={channel.kind} size="md" />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-2">
                    <span className="min-w-0 break-words font-medium">
                      {admin ? <Link to={`/channels/${encodeURIComponent(channel.id)}`} className="focus-ring rounded-sm hover:underline">{channel.name}</Link> : channel.name}
                    </span>
                    {channel.name !== label && <span className="text-xs text-muted">{label}</span>}
                  </div>
                  <div className="text-xs text-muted tabular-nums">
                    {channel.version === null ? 'No version' : `Version ${channel.version} · ${channel.pinned ? 'Pinned' : 'Follows latest'}`}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
