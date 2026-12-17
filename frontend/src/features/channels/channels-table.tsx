import {Ellipsis, Globe, MessagesSquare, Repeat, Settings2, TerminalSquare, type LucideIcon} from 'lucide-react';
import type {Channel, ChannelKind} from '@/lib/api';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Switch} from '@/ui/switch';
import {Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {CHANNEL_NAMES, channelRelease, channelStatus} from './status';

const ICONS: Record<ChannelKind, LucideIcon> = {web: Globe, api: TerminalSquare, slack: MessagesSquare};

/** One row per channel: what it is, whether it is on, the release it serves, its switch and its drawer. */
export function ChannelsTable({channels, hasRelease, busy, onToggle, onOpen, onChangeRelease}: {
  channels: Channel[];
  hasRelease: boolean;
  busy: boolean;
  onToggle: (channel: Channel) => void;
  onOpen: (kind: ChannelKind) => void;
  onChangeRelease: (channel: Channel) => void;
}) {
  return (
    <TableFrame>
      <Table stack aria-label="Channels">
        <TableHead>
          <TableRow>
            <TableHeaderCell>Channel</TableHeaderCell>
            <TableHeaderCell>Status</TableHeaderCell>
            <TableHeaderCell>Release</TableHeaderCell>
            <TableHeaderCell>On</TableHeaderCell>
            <TableHeaderCell><span className="sr-only">Actions</span></TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {channels.map((channel) => {
            const {name, detail} = CHANNEL_NAMES[channel.kind];
            const Icon = ICONS[channel.kind];
            const status = channelStatus(channel);
            return (
              <TableRow key={channel.kind}>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                    <div className="min-w-0 break-words">
                      <div className="font-medium">{name}</div>
                      <div className="text-xs text-muted">{detail}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell data-label="Status"><Badge dot tone={status.tone}>{status.label}</Badge></TableCell>
                <TableCell data-label="Release" className="text-muted">{channelRelease(channel)}</TableCell>
                <TableCell data-label="On">
                  <Switch
                    checked={channel.enabled}
                    disabled={busy || channel.status === 'setup' || (!channel.enabled && !hasRelease)}
                    aria-label={`${name} on`}
                    onClick={() => onToggle(channel)}
                  />
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button variant="ghost" size="sm" aria-label={`Configure ${name}`} onClick={() => onOpen(channel.kind)}>
                      <Settings2 aria-hidden />
                      Configure
                    </Button>
                    <Menu>
                      <MenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${name}`}><Ellipsis aria-hidden /></Button>
                      </MenuTrigger>
                      <MenuContent align="end">
                        <MenuItem disabled={!hasRelease || channel.status === 'setup'} onSelect={() => onChangeRelease(channel)}>
                          <Repeat aria-hidden /> Change release
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
