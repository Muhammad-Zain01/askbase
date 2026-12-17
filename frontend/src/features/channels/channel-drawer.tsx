import type {ReactNode} from 'react';
import {Link} from 'react-router';
import {Badge} from '@/ui/badge';
import {SheetContent} from '@/ui/sheet';
import type {Channel} from '@/lib/api';
import {channelStatus} from './status';

/** The shell every channel drawer shares: title, current state, and the kind's own fields as children. */
export function ChannelDrawer({title, description, channel, footer, children}: {
  title: string;
  description: string;
  channel: Channel;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const status = channelStatus(channel);
  return (
    <SheetContent title={title} description={description} footer={footer}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge dot tone={status.tone}>{status.label}</Badge>
          {channel.release === null ? (
            <span className="text-xs text-muted">
              <Link to="/releases" className="text-link">Publish a release</Link> before turning this channel on.
            </span>
          ) : (
            <span className="text-xs text-muted">{channel.enabled ? `Visitors use release ${channel.release}.` : 'Turn it on from the channels list.'}</span>
          )}
        </div>
        {children}
      </div>
    </SheetContent>
  );
}
