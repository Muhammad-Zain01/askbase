import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {KeysCard} from '@/features/keys/keys-card';
import {MAX_DAILY_LIMIT, MAX_GREETING, MAX_SPOKEN, updateChannel, type Channel, type VapiChannel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Field, Input} from '@/ui/input';
import {Textarea} from '@/ui/textarea';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {CopyField} from '../copy-field';
import {Instructions, OutsideLink, Term} from '../setup-steps';
import {useSectionSave} from '../use-section-save';
import {MESSAGE_KEYS, messageError, parseLimit, sameMessages, type VapiMessages} from '../vapi-messages';

type Props = {channel: VapiChannel; onChanged: (channel: Channel) => void};

const MODEL = 'askbase';

/** Phone calls through Vapi. Keys arrive with the channel list. `onReload` asks the page to load it again. */
export function VapiSections({channel, onChanged, onReload}: Props & {onReload: () => void}) {
  return (
    <>
      <ChannelPanel title="Connection" description="Vapi listens and speaks. AskBase writes each answer.">
        {channel.endpointUrl ? <VapiAddress url={channel.endpointUrl} /> : <NoAddress />}
        <p className="text-sm text-muted">Calls can look things up. They cannot use tools that change data.</p>
      </ChannelPanel>
      <KeysCard channelId={channel.id} keys={channel.keys} onChanged={onReload} />
      <Messages channel={channel} onChanged={onChanged} />
      <DailyLimit channel={channel} onChanged={onChanged} />
      <ChannelPanel title="Set up in Vapi">
        <VapiSteps greeting={channel.greeting} />
      </ChannelPanel>
    </>
  );
}

function VapiAddress({url}: {url: string}) {
  return (
    <>
      <CopyField label="Custom LLM URL" value={url} />
      <CopyField label="Model" value={MODEL} />
    </>
  );
}

function NoAddress() {
  return (
    <Alert tone="warning" title="No public address">
      Set ASKBASE_PUBLIC_URL to the HTTPS address of this installation and restart AskBase. The URL for Vapi appears on this channel’s page once it is set.
    </Alert>
  );
}

/** What to do in Vapi. The labels are the ones its dashboard shows. */
function VapiSteps({greeting}: {greeting: string}) {
  return (
    <Instructions items={[
      {title: 'Save the key', body: <p>In the <OutsideLink href="https://dashboard.vapi.ai">Vapi Dashboard</OutsideLink>, open <Term>Integrations</Term>, then <Term>Custom LLM</Term>. Paste this channel’s key into <Term>API Key</Term> and choose <Term>Save</Term>.</p>},
      {title: 'Choose the model', body: <p>Under <Term>Assistants</Term>, open your assistant and select <Term>Model</Term>. Choose <Term>Custom LLM</Term>, then paste the model and the URL.</p>},
      {title: 'Set the first message', body: <>
        <p>Vapi says it when a call starts. {greeting ? 'Use the greeting saved on this channel.' : 'Save the same text as the greeting on this channel, so the assistant knows how the call opened.'}</p>
        {greeting && <CopyField label="First Message" value={greeting} />}
      </>},
      {title: 'Leave the rest empty', body: <p>AskBase does not read Vapi’s system prompt or tools. Write instructions on this channel instead.</p>},
      {title: 'Publish and try it', body: <p>Choose <Term>Publish</Term> in Vapi and turn this channel on in AskBase. Then choose <Term>Talk</Term> in Vapi and ask a question.</p>},
    ]} />
  );
}

/** The last step of adding the channel. The key is on screen only here. */
export function VapiConnectSteps({channel, apiKey, error}: {channel: VapiChannel; apiKey: string | null; error: string}) {
  return (
    <>
      {apiKey ? (
        <>
          <Alert tone="warning">The key is shown only once. Copy it into Vapi before you close this.</Alert>
          <CopyField label="Key" value={apiKey} />
        </>
      ) : (
        <Alert tone="danger" title="The channel was added without a key">{error} Choose New key on the channel’s page.</Alert>
      )}
      {channel.endpointUrl ? <VapiAddress url={channel.endpointUrl} /> : <NoAddress />}
      <VapiSteps greeting={channel.greeting} />
    </>
  );
}

const MESSAGE_FIELDS: Record<keyof VapiMessages, {label: string; info: string; optional?: boolean}> = {
  greeting: {label: 'Greeting', optional: true, info: 'Vapi says its First Message, so use the same text there. The assistant is told that the call opened with it.'},
  pausedMessage: {label: 'While paused', info: 'Callers hear this while the channel is off. To hang up too, add the same text to End Call Phrases in Vapi.'},
  waitingMessage: {label: 'While looking something up', optional: true, info: 'Said once when an answer takes longer than 2.5 seconds. Leave it blank to stay silent.'},
  troubleMessage: {label: 'When an answer fails', info: 'Said when an answer fails or takes too long, or when a limit is reached.'},
};

function Messages({channel, onChanged}: Props) {
  const orgId = useOrgId();
  const [draft, setDraft] = useState<Partial<VapiMessages>>({});
  const save = useSectionSave();
  const shown: VapiMessages = {
    greeting: channel.greeting, pausedMessage: channel.pausedMessage, waitingMessage: channel.waitingMessage,
    troubleMessage: channel.troubleMessage, ...draft,
  };
  const errors = MESSAGE_KEYS.map((key) => messageError(shown[key], !MESSAGE_FIELDS[key].optional));
  return (
    <ChannelSection
      title="Messages"
      description="What callers hear besides the answers."
      dirty={!sameMessages(shown, channel)}
      canSave={errors.every((error) => !error)}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, shown)); setDraft({}); })}
      onDiscard={() => { setDraft({}); save.reset(); }}
    >
      {MESSAGE_KEYS.map((key, index) => (
        <Field key={key} label={MESSAGE_FIELDS[key].label} info={MESSAGE_FIELDS[key].info} optional={MESSAGE_FIELDS[key].optional} error={errors[index] || undefined}>
          {(props) => (
            <Textarea {...props} rows={2} maxLength={key === 'greeting' ? MAX_GREETING : MAX_SPOKEN} value={shown[key]}
              onChange={(event) => { setDraft({...draft, [key]: event.target.value}); save.edited(); }} />
          )}
        </Field>
      ))}
    </ChannelSection>
  );
}

function DailyLimit({channel, onChanged}: Props) {
  const orgId = useOrgId();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = draft ?? (channel.dailyLimit === null ? '' : String(channel.dailyLimit));
  const parsed = parseLimit(shown);
  return (
    <ChannelSection
      title="Daily limit"
      description="Stops a leaked key or an automated caller from using your model without end. Callers over the limit hear the message for a failed answer."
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
