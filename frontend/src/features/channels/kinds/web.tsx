import {ExternalLink} from 'lucide-react';
import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {MAX_CHANNEL_NAME, updateChannel, type Channel, type WebChannel} from '@/lib/api';
import {Field, Input} from '@/ui/input';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {CopyField} from '../copy-field';
import {hostedUrl} from '../embed';
import {useSectionSave} from '../use-section-save';

export function WebSections({channel, onChanged}: {channel: WebChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const save = useSectionSave();
  const [draft, setDraft] = useState<string | null>(null);
  const title = draft ?? channel.title;
  return (
    <>
      <ChannelPanel title="Hosted page">
        {channel.enabled && channel.version !== null ? (
          <>
            <CopyField label="Hosted link" value={hostedUrl(channel.id)} hint="Anyone with this link can chat with your assistant." />
            <a href={hostedUrl(channel.id)} target="_blank" rel="noopener" className="text-link inline-flex items-center gap-1 text-sm">
              Open chat <ExternalLink aria-hidden className="size-3.5" />
            </a>
          </>
        ) : <p className="text-sm text-muted">The hosted link appears once this channel is on.</p>}
      </ChannelPanel>
      <ChannelSection
        title="Page title"
        dirty={title.trim() !== channel.title}
        save={save}
        onSave={() => void save.run(async () => {
          onChanged(await updateChannel(orgId, channel.id, {title: title.trim()}));
          setDraft(null);
        })}
        onDiscard={() => { setDraft(null); save.reset(); }}
      >
        <Field label="Public title" optional hint="Shown in the header and chat. Leave blank to use your organization name.">
          {props => <Input {...props} value={title} maxLength={MAX_CHANNEL_NAME} onChange={e => { setDraft(e.target.value); save.edited(); }} />}
        </Field>
      </ChannelSection>
    </>
  );
}
