import {Ellipsis, Repeat, Settings2, Trash2} from 'lucide-react';
import {Link, useNavigate} from 'react-router';
import type {Channel} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {Switch} from '@/ui/switch';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {Tooltip} from '@/ui/tooltip';
import {channelPath} from './channel-path';
import {CHANNEL_TYPES, channelStatus, channelVersion} from './status';

/**
 * One line per channel: its name (a link to its page), what it is, its status, the version it serves, the last visitor activity and its switch. The row menu holds Configure, Change version and Remove, so every action is a keyboard stop.
 * Links carry the table's address so the page can return to the same filters.
 */
export function ChannelsTable({channels, search, pending, onToggle, onChangeVersion, onRemove}: {
  channels: readonly Channel[];
  /** The table's own query string, handed to a channel's page for its way back. */
  search: string;
  /** The channel whose switch is being saved. */
  pending: string | null;
  onToggle: (channel: Channel) => void;
  onChangeVersion: (channel: Channel) => void;
  onRemove: (channel: Channel) => void;
}) {
  const navigate = useNavigate();
  return (
    <Table stack aria-label="Channels">
      <TableHead>
        <tr>
          <TableHeaderCell scope="col">Name</TableHeaderCell>
          <TableHeaderCell scope="col" className="hidden @2xl:table-cell">Kind</TableHeaderCell>
          <TableHeaderCell scope="col">Status</TableHeaderCell>
          <TableHeaderCell scope="col">Version</TableHeaderCell>
          <TableHeaderCell scope="col" className="hidden @4xl:table-cell">Last activity</TableHeaderCell>
          <TableHeaderCell scope="col" className="w-16">On</TableHeaderCell>
          <TableHeaderCell scope="col" className="w-12"><span className="sr-only">Actions</span></TableHeaderCell>
        </tr>
      </TableHead>
      <TableBody>
        {channels.map((channel) => {
          const {name} = channel;
          const {label, icon: Icon} = CHANNEL_TYPES[channel.kind];
          const status = channelStatus(channel);
          const badge = <Badge dot tone={status.tone}>{status.label}</Badge>;
          return (
            <TableRow key={channel.id} className="[&>td]:py-1">
              <TableCell className="max-w-0 @2xl:w-[30%]">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/8 text-primary [&_svg]:size-4" aria-hidden>
                    <Icon />
                  </span>
                  <div className="min-w-0">
                    <Link to={channelPath(channel.id)} state={{search}} className="focus-ring block truncate rounded-sm font-medium hover:underline" title={name}>
                      {name}
                    </Link>
                    <span className="block text-xs text-muted @2xl:hidden">{label}</span>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden whitespace-nowrap text-muted @2xl:table-cell">{label}</TableCell>
              <TableCell className="whitespace-nowrap">
                {channel.error && channel.status === 'attention' ? (
                  <Tooltip label={channel.error}>
                    <span tabIndex={0} className="focus-ring inline-flex rounded-sm">{badge}</span>
                  </Tooltip>
                ) : badge}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs text-muted tabular-nums">{channelVersion(channel)}</TableCell>
              <TableCell className="hidden whitespace-nowrap text-xs text-muted tabular-nums @4xl:table-cell">
                {channel.lastActivityAt ? formatDateTime(channel.lastActivityAt) : '–'}
              </TableCell>
              <TableCell>
                <Switch
                  checked={channel.enabled}
                  disabled={pending !== null || (!channel.enabled && channel.version === null)}
                  aria-label={`${name} on`}
                  aria-busy={pending === channel.id}
                  title={!channel.enabled && channel.version === null ? 'Publish a version first' : channel.enabled ? 'Turn off' : 'Turn on'}
                  onClick={() => onToggle(channel)}
                />
              </TableCell>
              <TableCell>
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${name}`}><Ellipsis aria-hidden /></Button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem onSelect={() => void navigate(channelPath(channel.id), {state: {search}})}>
                      <Settings2 aria-hidden /> Configure
                    </MenuItem>
                    <MenuItem disabled={channel.version === null} onSelect={() => onChangeVersion(channel)}>
                      <Repeat aria-hidden /> Change version
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem tone="danger" onSelect={() => onRemove(channel)}>
                      <Trash2 aria-hidden /> Remove channel
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
