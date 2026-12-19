import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {WebsiteInputs} from '@/features/settings/allowed-websites';
import {websiteFields, type WebsiteField} from '@/features/settings/website-fields';
import {MAX_ORIGINS, updateChannel, type Channel, type WidgetChannel} from '@/lib/api';
import {Field, Input} from '@/ui/input';
import {Switch} from '@/ui/switch';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {useSectionSave} from '../use-section-save';
import {CopyField} from '../copy-field';
import {widgetSnippet} from '../embed';
import {checkOrigins, normalizeOrigin, sameOrigins} from '../origins';

type Props = {channel: WidgetChannel; onChanged: (channel: Channel) => void};

export function WidgetSections({channel, onChanged}: Props) {
  return (
    <>
      <ChannelPanel title="Install widget">
        <CopyField label="Embed code" multiline value={widgetSnippet(channel.id)} hint="Paste before </body> on each allowed website." />
        {channel.acceptsLegacyEmbed && <p className="text-sm text-muted">Existing embed codes from before the split still use this widget. Turning it off also stops those embeds.</p>}
        {!channel.enabled && <p className="text-sm text-muted">Turn on this widget to start answering visitors.</p>}
      </ChannelPanel>
      <AllowedWebsites channel={channel} onChanged={onChanged} />
      <WidgetExperience channel={channel} onChanged={onChanged} />
    </>
  );
}

function WidgetExperience({channel, onChanged}: Props) {
  const orgId = useOrgId();
  const save = useSectionSave();
  const [draft, setDraft] = useState<Pick<WidgetChannel, 'welcome' | 'autofocus'> | null>(null);
  const {welcome, autofocus} = draft ?? channel;
  return (
    <ChannelSection
      title="When the widget opens"
      dirty={welcome !== channel.welcome || autofocus !== channel.autofocus}
      save={save}
      onSave={() => void save.run(async () => {
        onChanged(await updateChannel(orgId, channel.id, {welcome: welcome.trim(), autofocus}));
        setDraft(null);
      })}
      onDiscard={() => { setDraft(null); save.reset(); }}
    >
      <Field label="Welcome message" optional info="Replaces the default greeting before the first question. Leave blank to use your organization name.">
        {props => <Input {...props} maxLength={160} placeholder="How can we help?" value={welcome}
          onChange={e => { setDraft({welcome: e.target.value, autofocus}); save.edited(); }} />}
      </Field>
      <label className="flex items-center justify-between gap-4 text-sm">
        Focus the question box on first open
        <Switch checked={autofocus} onClick={() => { setDraft({welcome, autofocus: !autofocus}); save.edited(); }} />
      </label>
    </ChannelSection>
  );
}

function AllowedWebsites({channel, onChanged}: Props) {
  const orgId = useOrgId();
  const [fields, setFields] = useState<WebsiteField[] | null>(null);
  const save = useSectionSave();
  const shown = fields ?? websiteFields(channel.allowedOrigins);
  const checked = checkOrigins(shown);
  const dirty = !!checked.error || !sameOrigins(checked.origins, channel.allowedOrigins);
  return (
    <ChannelSection
      title="Allowed websites"
      description={`Websites that may embed the widget. Add up to ${MAX_ORIGINS} without page paths. For local testing, include the port, e.g. http://localhost:3000.`}
      dirty={dirty}
      canSave={!checked.error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {allowedOrigins: checked.origins})); setFields(null); })}
      onDiscard={() => { setFields(null); save.reset(); }}
    >
      <Field label="Allowed websites" optional hint="Leave empty to allow embedding only on this AskBase site. Changes apply on the next page load." error={checked.error}>
        {(props) => (
          <WebsiteInputs id={props.id} describedBy={props['aria-describedby']} fields={shown} onChange={(next) => { setFields(next); save.edited(); }} normalize={normalizeOrigin} limit={MAX_ORIGINS} />
        )}
      </Field>
    </ChannelSection>
  );
}
