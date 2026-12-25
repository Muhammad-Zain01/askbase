import type {Channel} from '@/lib/api';
import {Switch} from '@/ui/switch';

/** Turns a channel on or off. It needs a version to be turned on. `onColor` is for the coloured tile. */
export function ChannelSwitch({channel, pending, onToggle, onColor}: {
  channel: Channel;
  /** The channel whose switch is being saved. */
  pending: string | null;
  onToggle: (channel: Channel) => void;
  onColor?: boolean;
}) {
  const blocked = !channel.enabled && channel.version === null;
  return (
    <Switch
      checked={channel.enabled}
      onColor={onColor}
      disabled={pending !== null || blocked}
      aria-label={`${channel.name} on`}
      aria-busy={pending === channel.id}
      title={blocked ? 'Publish a version first' : channel.enabled ? 'Turn off' : 'Turn on'}
      onClick={() => onToggle(channel)}
    />
  );
}
