import {Pin} from 'lucide-react';
import {Link} from 'react-router';
import {ChannelIcon} from '@/features/channels/channel-icon';
import type {Dashboard} from '@/lib/api/dashboard';
import {cn} from '@/lib/cn';
import {buttonVariants} from '@/ui/button-variants';
import {Tile, TileHeader} from '@/ui/tile';
import {tileRow} from './tile-row';

/** Each channel that is on and the version its visitors get. A pin marks a channel that stays on its version. */
export function LiveChannels({serving, admin}: {serving: Dashboard['serving']; admin: boolean}) {
  return (
    <Tile className="only:flex-1">
      <TileHeader title="Live channels" count={serving.length}
        actions={admin && serving.length > 0 && <Link className={cn(buttonVariants({variant: 'outline', size: 'sm'}), 'px-2.5')} to="/channels">Manage</Link>} />
      {serving.length === 0 ? (
        <div role="status" className="space-y-3 text-sm text-muted">
          <p>No channels are on.</p>
          {admin && <Link to="/channels" className={cn(buttonVariants({variant: 'outline', size: 'sm'}))}>Turn on a channel</Link>}
        </div>
      ) : (
        <ul aria-label="Live channels" className="-mx-2 max-h-96 space-y-1 overflow-y-auto">
          {serving.map(channel => {
            const content = <>
              <ChannelIcon kind={channel.kind} />
              <span title={channel.name} className="min-w-0 flex-1 truncate font-medium">{channel.name}</span>
              <span className="flex shrink-0 items-center gap-1 text-2xs text-muted tabular-nums">
                {channel.pinned && <Pin className="size-3" role="img" aria-label="Pinned" />}
                {channel.version === null ? 'No version' : <><span className="sr-only">Version {channel.version}</span><span aria-hidden>v{channel.version}</span></>}
              </span>
            </>;
            return (
              <li key={channel.id}>
                {admin ? <Link to={`/channels/${encodeURIComponent(channel.id)}`} className={cn(tileRow, 'focus-ring hover:bg-background')}>{content}</Link>
                  : <div className={tileRow}>{content}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </Tile>
  );
}
