import {ExternalLink, RotateCw} from 'lucide-react';
import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, relinkChannel, testWhatsApp, updateChannel, type Channel, type WhatsAppChannel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {toast} from '@/ui/toast';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {CopyField} from '../copy-field';
import {contactError, parsePhones} from '../phone-numbers';
import {sameUsers} from '../slack-users';
import {useSectionSave} from '../use-section-save';
import {PROVIDER_NAME, stateText} from '../whatsapp-state';
import {ChannelCredentials} from './channel-credentials';
import {ConnectionTestSection} from './connection-test';
import {DailyLimit} from './daily-limit';
import {ContactField, NoPublicAddress, PhonesField, RegisterNumber, WebhookSteps, WhatsAppChecklist} from './whatsapp-setup';

type Props = {channel: WhatsAppChannel; onChanged: (channel: Channel) => void};

export function WhatsAppConnection({channel, onChanged, onReload}: Props & {onReload: () => void}) {
  const orgId = useOrgId();
  return (
    <>
      <NumberPanel channel={channel} onChanged={onChanged} />
      <MessagesPanel channel={channel} onChanged={onChanged} onReload={onReload} />
      <ChannelCredentials channel={channel} onChanged={onChanged} />
      <ConnectionTestSection
        provider="WhatsApp"
        ask="Check the saved keys, the number’s registration and where its messages go."
        progress={`Asking ${PROVIDER_NAME[channel.provider]} about this number.`}
        run={async () => {
          const found = await testWhatsApp(orgId, channel.id);
          const missing = [!found.registered && 'the number is not registered yet', !found.connected && 'its messages do not come to this channel yet'].filter(Boolean);
          if (missing.length) throw new Error(`The keys work, but ${missing.join(' and ')}.`);
          return `Connected as ${found.name ? `${found.name}, ` : ''}${found.number}. Its messages come to this channel.`;
        }}
        onTested={onReload}
      />
    </>
  );
}

export function WhatsAppSettings({channel, onChanged}: Props) {
  return (
    <>
      <HumanContact channel={channel} onChanged={onChanged} />
      <AllowedPeople channel={channel} onChanged={onChanged} />
      <DailyLimit
        channel={channel}
        description="Stops automatic senders from using your model without end. Messages over the limit get no reply. One person gets at most 100 answers in 24 hours."
        onChanged={onChanged}
      />
    </>
  );
}

function NumberPanel({channel, onChanged}: Props) {
  const link = `https://wa.me/${channel.number.slice(1)}`;
  return (
    <ChannelPanel title="Number" description="AskBase answers text and voice messages in private chats. It asks people who send a voice message to type. It ignores groups, stickers and files without a caption.">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm font-medium tabular-nums">{channel.number}</p>
        {channel.accountName && <p className="text-sm text-muted">{channel.accountName}</p>}
        {!channel.registered && <Badge dot tone="warning">Not registered</Badge>}
      </div>
      <CopyField label="Chat link" value={link} hint={!channel.enabled ? 'The assistant answers once this channel is on.' : channel.allowedUsers.length ? 'Only the allowed people get an answer.' : 'Anyone with this link can chat with your assistant.'} />
      <a href={link} target="_blank" rel="noopener" className="text-link inline-flex items-center gap-1 text-sm">
        Open in WhatsApp <ExternalLink aria-hidden className="size-3.5" />
      </a>
      {!channel.registered && <RegisterNumber channel={channel} onChanged={onChanged} />}
    </ChannelPanel>
  );
}

/** Whether the provider sends the number's messages here, and how to make it. */
function MessagesPanel({channel, onChanged, onReload}: Props & {onReload: () => void}) {
  const orgId = useOrgId();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const working = channel.webhookState === 'receiving';
  const provider = PROVIDER_NAME[channel.provider];

  async function connect() {
    setBusy(true);
    setError('');
    try {
      onChanged(await relinkChannel(orgId, channel.id));
      setAsking(false);
      toast(`Connected to ${provider}`);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ChannelPanel
      title={`Messages from ${provider}`}
      actions={
        <>
          {!working && <Button variant="ghost" size="sm" onClick={onReload}><RotateCw aria-hidden /> Check again</Button>}
          <Button variant="outline" size="sm" disabled={!channel.webhookUrl} onClick={() => setAsking(true)}>Connect to {provider}</Button>
        </>
      }
    >
      {!channel.webhookUrl && <NoPublicAddress provider={channel.provider} />}
      {channel.error && !channel.enabled && <Alert tone="warning" title="Needs attention">{channel.error}</Alert>}
      {working ? <p className="text-sm text-muted">{stateText(channel.provider, 'receiving')}</p> : (
        <>
          <WhatsAppChecklist channel={channel} />
          <WebhookSteps channel={channel} />
        </>
      )}
      {asking && (
        <ConfirmSheet
          title={`Send messages for ${channel.number} here?`}
          description="Another service that uses this number stops getting its messages."
          action={busy ? 'Connecting…' : `Connect to ${provider}`}
          busy={busy}
          error={error}
          onClose={() => { setAsking(false); setError(''); }}
          onConfirm={() => void connect()}
        />
      )}
    </ChannelPanel>
  );
}

function HumanContact({channel, onChanged}: Props) {
  const orgId = useOrgId();
  const [draft, setDraft] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = draft ?? channel.contact;
  const error = contactError(shown, channel.number);
  return (
    <ChannelSection
      title="Human contact"
      single
      dirty={shown.trim() !== channel.contact}
      canSave={!error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {contact: shown.trim()})); setDraft(null); })}
      onDiscard={() => { setDraft(null); save.reset(); }}
    >
      <ContactField value={shown} error={error} onChange={(value) => { setDraft(value); save.edited(); }} />
    </ChannelSection>
  );
}

function AllowedPeople({channel, onChanged}: Props) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = text ?? channel.allowedUsers.join(', ');
  const parsed = parsePhones(shown);
  return (
    <ChannelSection
      title="Allowed people"
      single
      dirty={!!parsed.error || !sameUsers(parsed.users, channel.allowedUsers)}
      canSave={!parsed.error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {allowedUsers: parsed.users})); setText(null); })}
      onDiscard={() => { setText(null); save.reset(); }}
    >
      <PhonesField value={shown} error={parsed.error} onChange={(value) => { setText(value); save.edited(); }} />
    </ChannelSection>
  );
}
