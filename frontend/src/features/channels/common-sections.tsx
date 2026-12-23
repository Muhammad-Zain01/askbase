import {Repeat} from 'lucide-react';
import {useState} from 'react';
import {Link} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {MAX_CHANNEL_NAME, MAX_INSTRUCTIONS, updateChannel, type Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {Switch} from '@/ui/switch';
import {Textarea} from '@/ui/textarea';
import {ChannelPanel, ChannelSection} from './channel-section';
import {useSectionSave} from './use-section-save';
import {channelStatus, channelVersion} from './status';
import {useChannelToggle} from './use-channel-toggle';

function statusText(channel: Channel): string {
  if (channel.kind !== 'vapi') return channel.enabled ? 'On. People can use this channel now.' : 'Off. Nobody can use this channel until it is turned on.';
  if (!channel.enabled) return 'Paused. Callers hear your paused message, and no answer is written.';
  return channel.keys.some((key) => key.lastUsedAt) ? 'On. Callers get answers now.' : 'On. Waiting for the first call.';
}

/** The switch. It acts at once and saves nothing else. A channel needs a version to be turned on. */
export function StatusSection({channel, onChanged}: {channel: Channel; onChanged: (channel: Channel) => void}) {
  const {pending, failure, toggle} = useChannelToggle(onChanged);
  const status = channelStatus(channel);
  const blocked = !channel.enabled && channel.version === null;
  return (
    <ChannelPanel title="Status">
      {channel.status === 'attention' && channel.error && <Alert tone="warning" title="Needs attention">{channel.error}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <Badge dot tone={status.tone}>{status.label}</Badge>
        <p className="min-w-0 flex-1 basis-56 text-sm text-muted">
          {blocked
            ? <><Link to="/versions" className="text-link">Publish a version</Link> before turning this channel on.</>
            : statusText(channel)}
        </p>
        <Switch
          checked={channel.enabled}
          disabled={pending !== null || blocked}
          aria-label={`${channel.name} on`}
          aria-busy={pending !== null}
          title={blocked ? 'Publish a version first' : channel.enabled ? 'Turn off' : 'Turn on'}
          onClick={() => void toggle(channel)}
        />
      </div>
      {failure && <Alert tone="danger">{failure}</Alert>}
    </ChannelPanel>
  );
}

/** Which version the channel serves. Changing it is its own dialog and saves nothing else. */
export function VersionSection({channel, onChange}: {channel: Channel; onChange: () => void}) {
  return (
    <ChannelPanel
      title="Version"
      description="The version visitors read through this channel."
      actions={
        <Button variant="outline" size="sm" disabled={channel.version === null} onClick={onChange}>
          <Repeat aria-hidden /> Change version
        </Button>
      }
    >
      <p className="text-sm tabular-nums">{channelVersion(channel)}</p>
    </ChannelPanel>
  );
}

/** The name people see in lists and history. */
export function NameSection({channel, onChanged}: {channel: Channel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = draft ?? channel.name;
  const trimmed = shown.trim();
  const dirty = trimmed !== channel.name;
  return (
    <ChannelSection
      title="Name"
      dirty={dirty}
      canSave={!!trimmed}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {name: trimmed})); setDraft(null); })}
      onDiscard={() => { setDraft(null); save.reset(); }}
    >
      <Field label="Name" info="Shown in the channel list and in Conversations. Each name is used once.">
        {(props) => <Input {...props} value={shown} maxLength={MAX_CHANNEL_NAME} onChange={(event) => { setDraft(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}

/** Instructions added after the version's own, on this channel only. */
export function InstructionsSection({channel, onChanged}: {channel: Channel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = draft ?? channel.instructions;
  const trimmed = shown.trim();
  const dirty = trimmed !== channel.instructions;
  return (
    <ChannelSection
      title="Instructions"
      description="These instructions follow the assistant's own instructions and apply only to this channel."
      dirty={dirty}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {instructions: trimmed})); setDraft(null); })}
      onDiscard={() => { setDraft(null); save.reset(); }}
    >
      <Field label="Instructions for this channel" optional>
        {(props) => <Textarea {...props} placeholder={channel.kind === 'widget' ? 'Keep replies short. Ask one question at a time.' : undefined} value={shown} maxLength={MAX_INSTRUCTIONS} onChange={(event) => { setDraft(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}
