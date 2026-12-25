import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {MAX_DAILY_LIMIT, updateChannel, type Channel, type VapiChannel, type WhatsAppChannel} from '@/lib/api';
import {Field, Input} from '@/ui/input';
import {ChannelSection} from '../channel-section';
import {useSectionSave} from '../use-section-save';
import {parseLimit} from '../vapi-messages';

/** How many answers a channel may write in 24 hours. */
export function DailyLimit({channel, description, onChanged}: {channel: VapiChannel | WhatsAppChannel; description: string; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = draft ?? (channel.dailyLimit === null ? '' : String(channel.dailyLimit));
  const parsed = parseLimit(shown);
  return (
    <ChannelSection
      title="Daily limit"
      description={description}
      dirty={!!parsed.error || parsed.limit !== channel.dailyLimit}
      canSave={!parsed.error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {dailyLimit: parsed.limit})); setDraft(null); })}
      onDiscard={() => { setDraft(null); save.reset(); }}
    >
      <Field label="Answers in 24 hours" optional hint={`Up to ${MAX_DAILY_LIMIT.toLocaleString('en-US')}. Leave it blank for no limit.`} error={parsed.error || undefined}>
        {(props) => <Input {...props} inputMode="numeric" autoComplete="off" value={shown} onChange={(event) => { setDraft(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}
