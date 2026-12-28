import {Plus} from 'lucide-react';
import {useId, useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {addChannel, createApiKey, errorMessage, connectGmail, connectMeta, connectSlack, connectTelegram, connectTwilio, MAX_CHANNEL_NAME, type Channel, type ChannelKind, type VapiChannel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {Sheet, SheetClose, SheetContent, SheetTrigger} from '@/ui/sheet';
import {SheetChoice} from '@/ui/sheet-choice';
import {StepProgress} from '@/ui/step-progress';
import {toast} from '@/ui/toast';
import {GmailConnectionFields, type GmailFields} from './kinds/gmail';
import {SlackConnectionFields, type SlackFields} from './kinds/slack';
import {SlackCreateSteps, SlackEventSteps} from './kinds/slack-setup';
import {TelegramConnectionFields, type TelegramFields} from './kinds/telegram';
import {VapiConnectSteps} from './kinds/vapi';
import {MetaConnectionFields, TwilioConnectionFields, TwilioPrepareSteps, WhatsAppFinishStep, WhatsAppPrepareSteps, WhatsAppProviderChoice} from './kinds/whatsapp-setup';
import {cleanPhone, parsePhones} from './phone-numbers';
import {parseSenders} from './senders';
import {parseUsers} from './slack-users';
import {ChannelIcon} from './channel-icon';
import {CHANNEL_GROUPS, CHANNEL_TYPES, suggestedName} from './status';
import {parseTelegramUsers} from './telegram-users';
import {useSectionSave} from './use-section-save';
import {EMPTY_WHATSAPP, PROVIDER_NAME, whatsAppReady, type WhatsAppFields, type WhatsAppProvider} from './whatsapp-state';

/** Kinds that take three screens: prepare the provider, paste its keys, then finish on its side with what the new channel got. */
const STEPS: Partial<Record<ChannelKind, readonly string[]>> = {
  slack: ['Create the app', 'Connect', 'Turn on events'],
  whatsapp: ['Prepare the number', 'Paste the keys', 'Turn on messages'],
};

type Draft = {name: string} & (
  | {kind: 'web' | 'widget' | 'api' | 'vapi'}
  | ({kind: 'slack'} & SlackFields)
  | ({kind: 'gmail'} & GmailFields)
  | ({kind: 'telegram'} & TelegramFields)
  | ({kind: 'whatsapp'; provider: WhatsAppProvider | null} & WhatsAppFields)
);

function ready(draft: Draft, error: string) {
  if (!draft.name.trim() || error) return false;
  if (draft.kind === 'slack') return !!draft.token.trim() && !!draft.secret.trim();
  if (draft.kind === 'gmail') return !!draft.address.trim() && !!draft.password.trim();
  if (draft.kind === 'telegram') return !!draft.token.trim();
  if (draft.kind === 'whatsapp') return !!draft.provider && whatsAppReady(draft.provider, draft);
  return true;
}

export function AddChannelDrawer({channels, onAdded}: {
  channels: readonly Channel[] | undefined;
  onAdded: (channel: Channel) => void;
}) {
  const orgId = useOrgId();
  const formId = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [previous, setPrevious] = useState<ChannelKind | null>(null);
  const save = useSectionSave();
  const [prepared, setPrepared] = useState(false);
  // The channel that was just added, while a last screen says what to do with it. A new Vapi key is shown only there.
  const [added, setAdded] = useState<{channel: Channel; key?: string | null; error?: string} | null>(null);

  function changeOpen(next: boolean) {
    if (save.saving) return;
    setOpen(next);
    // An added channel is handed over once its last step is closed, since that opens its page.
    if (!next && added) onAdded(added.channel);
    setAdded(null);
    setPrepared(false);
    setDraft(null);
    setPrevious(null);
    save.reset();
  }

  function choose(kind: ChannelKind) {
    const name = suggestedName(kind, channels?.map(channel => channel.name) ?? []);
    setPrevious(kind);
    if (kind === 'slack') setDraft({kind, name, token: '', secret: '', people: ''});
    else if (kind === 'gmail') setDraft({kind, name, address: '', password: '', people: ''});
    else if (kind === 'telegram') setDraft({kind, name, token: '', people: ''});
    else if (kind === 'whatsapp') setDraft({kind, name, provider: null, ...EMPTY_WHATSAPP});
    else setDraft({kind, name});
  }

  const allowed = draft?.kind === 'slack' ? parseUsers(draft.people)
    : draft?.kind === 'gmail' ? parseSenders(draft.people)
      : draft?.kind === 'telegram' ? parseTelegramUsers(draft.people)
        : draft?.kind === 'whatsapp' ? parsePhones(draft.people) : {users: [], error: ''};
  const connect = draft?.kind === 'slack' || draft?.kind === 'gmail' || draft?.kind === 'telegram' || draft?.kind === 'whatsapp';
  const label = draft && CHANNEL_TYPES[draft.kind].label;
  // WhatsApp first asks who carries the messages.
  const provider = draft?.kind === 'whatsapp' ? draft.provider : null;
  const choosing = draft?.kind === 'whatsapp' && !provider;
  const steps = draft && !choosing ? STEPS[draft.kind] : undefined;
  const step = !steps ? null : added ? 2 : prepared ? 1 : 0;
  const title = !draft ? 'Add a channel' : added ? (draft.kind === 'vapi' ? 'Connect it in Vapi' : `${label} connected`) : connect ? `Connect ${label}` : `Name your ${label} channel`;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (choosing) return;
    if (step === 0) return setPrepared(true);
    if (added) return;
    if (!draft || !ready(draft, allowed.error)) return;
    void save.run(async () => {
      const name = draft.name.trim();
      if (draft.kind === 'slack') {
        setAdded({channel: await connectSlack(orgId, {name, botToken: draft.token.trim(), signingSecret: draft.secret.trim(), allowedUsers: allowed.users})});
      } else if (draft.kind === 'whatsapp') {
        const people = {name, contact: draft.contact.trim(), allowedUsers: allowed.users};
        setAdded({channel: draft.provider === 'twilio'
          ? await connectTwilio(orgId, {...people, accountSid: draft.accountSid.trim(), authToken: draft.authToken.trim(), number: cleanPhone(draft.number)})
          : await connectMeta(orgId, {
              ...people, phoneNumberId: draft.phoneNumberId.trim(), accountId: draft.accountId.trim(), accessToken: draft.token.trim(), appSecret: draft.secret.trim(),
            })});
      } else if (draft.kind === 'gmail') {
        const channel = await connectGmail(orgId, {name, address: draft.address.trim(), appPassword: draft.password, allowedUsers: allowed.users});
        toast('Gmail connected. Turn it on when you are ready.');
        onAdded(channel);
      } else if (draft.kind === 'telegram') {
        const channel = await connectTelegram(orgId, {name, botToken: draft.token.trim(), allowedUsers: allowed.users});
        toast('Telegram connected. Turn it on when you are ready.');
        onAdded(channel);
      } else if (draft.kind === 'vapi') {
        const channel = await addChannel(orgId, 'vapi', name) as VapiChannel;
        try {
          const {key, ...saved} = await createApiKey(orgId, channel.id, 'Vapi');
          setAdded({channel: {...channel, keys: [saved]}, key});
        } catch (caught) {
          // The channel exists by now, so adding it again would fail on its name.
          setAdded({channel, key: null, error: errorMessage(caught)});
        }
      } else {
        onAdded(await addChannel(orgId, draft.kind, name));
      }
    });
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetTrigger asChild>
        <Button size={channels?.length === 0 ? 'sm' : undefined} disabled={!channels}><Plus aria-hidden /> Add channel</Button>
      </SheetTrigger>
      <SheetContent
        title={title}
        description={!draft ? 'Add as many of each kind as you need.'
          : added ? (draft.kind === 'vapi' ? 'Copy these into Vapi. All but the key stay on the channel’s page.' : `One last step in ${provider ? PROVIDER_NAME[provider] : label}, so messages reach AskBase. It stays on the channel’s page.`)
          : choosing ? 'Choose how WhatsApp messages reach AskBase.'
          : connect ? 'Credentials are encrypted and cannot be shown again.' : 'New channels start off. Turn one on when it is set up.'}
        closeDisabled={save.saving}
        footer={!draft ? (
          <SheetClose asChild><Button variant="outline">Cancel</Button></SheetClose>
        ) : added ? (
          <Button onClick={() => changeOpen(false)}>Done</Button>
        ) : (
          <>
            <Button variant="outline" disabled={save.saving} onClick={() => { if (step === 1) setPrepared(false); else if (provider && draft.kind === 'whatsapp') setDraft({...draft, provider: null}); else setDraft(null); save.reset(); }}>Back</Button>
            {choosing ? null : step === 0 ? (
              <Button key="next" type="submit" form={formId}>Next</Button>
            ) : (
              <Button key="connect" type="submit" form={formId} loading={save.saving} disabled={!ready(draft, allowed.error)}>
                {connect ? title : 'Add channel'}
              </Button>
            )}
          </>
        )}
      >
        {draft ? (
          <form id={formId} onSubmit={submit}>
            <fieldset disabled={save.saving} className="min-w-0 space-y-4">
              {steps && step !== null && <StepProgress key={step} steps={steps} current={step} />}
              {choosing ? <WhatsAppProviderChoice onSelect={(chosen) => { if (draft.kind === 'whatsapp') setDraft({...draft, provider: chosen}); }} />
                : step === 0 ? (provider === 'meta' ? <WhatsAppPrepareSteps /> : provider ? <TwilioPrepareSteps /> : <SlackCreateSteps />) : added ? <FinishStep added={added} onChanged={(channel) => setAdded({...added, channel})} /> : (
                <>
                  <Field label="Name" info="Shown in the channel list and in Conversations. Each name is used once.">
                    {props => <Input {...props} autoFocus required maxLength={MAX_CHANNEL_NAME} value={draft.name} onChange={event => setDraft({...draft, name: event.target.value})} />}
                  </Field>
                  {draft.kind === 'slack' && <SlackConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />}
                  {draft.kind === 'telegram' && <TelegramConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />}
                  {draft.kind === 'whatsapp' && (provider === 'twilio'
                    ? <TwilioConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />
                    : <MetaConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />)}
                  {draft.kind === 'gmail' && <GmailConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />}
                </>
              )}
              {save.error && <Alert tone="danger" title={connect ? `${label} was not connected` : undefined}>{save.error}</Alert>}
            </fieldset>
          </form>
        ) : (
          <div className="@container space-y-5">
            {CHANNEL_GROUPS.map((group) => (
              <section key={group.label} aria-label={group.label} className="space-y-2">
                <h3 className="text-xs font-medium text-muted">{group.label}</h3>
                <ul className="grid gap-2 @md:grid-cols-2">
                  {group.kinds.map((option) => {
                    const {label, about} = CHANNEL_TYPES[option];
                    return (
                      <li key={option} className="grid">
                        <SheetChoice logo={<ChannelIcon kind={option} />} label={label} description={about} autoFocus={option === previous} onSelect={() => choose(option)} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** What is left to do on the provider's side with a channel that was just added. */
function FinishStep({added, onChanged}: {added: {channel: Channel; key?: string | null; error?: string}; onChanged: (channel: Channel) => void}) {
  const {channel} = added;
  if (channel.kind === 'slack') return <SlackEventSteps webhookUrl={channel.webhookUrl} />;
  if (channel.kind === 'vapi') return <VapiConnectSteps channel={channel} apiKey={added.key ?? null} error={added.error ?? ''} />;
  return channel.kind === 'whatsapp' ? <WhatsAppFinishStep channel={channel} onChanged={onChanged} /> : null;
}
