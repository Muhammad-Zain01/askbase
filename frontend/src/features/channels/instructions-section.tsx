import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {MAX_INSTRUCTIONS, updateChannel, type Channel} from '@/lib/api';
import {Field} from '@/ui/input';
import {Textarea} from '@/ui/textarea';
import {ChannelSection} from './channel-section';
import {useSectionSave} from './use-section-save';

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
      single
      dirty={dirty}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {instructions: trimmed})); setDraft(null); })}
      onDiscard={() => { setDraft(null); save.reset(); }}
    >
      <Field label="Instructions for this channel" optional info="These follow the assistant’s own instructions and apply only to this channel.">
        {(props) => <Textarea {...props} placeholder={channel.kind === 'widget' ? 'Keep replies short. Ask one question at a time.' : undefined} value={shown} maxLength={MAX_INSTRUCTIONS} onChange={(event) => { setDraft(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}
