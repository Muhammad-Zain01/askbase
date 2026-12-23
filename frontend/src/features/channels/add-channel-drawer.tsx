import {Plus} from 'lucide-react';
import {useId, useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {addChannel, createApiKey, errorMessage, connectGmail, connectSlack, connectTelegram, MAX_CHANNEL_NAME, CHANNEL_KINDS, type Channel, type ChannelKind, type SlackChannel, type VapiChannel} from '@/lib/api';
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
import {parseSenders} from './senders';
import {parseUsers} from './slack-users';
import {ChannelIcon} from './channel-icon';
import {CHANNEL_TYPES, suggestedName} from './status';
import {parseTelegramUsers} from './telegram-users';
import {useSectionSave} from './use-section-save';

const SLACK_STEPS = ['Create the app', 'Connect', 'Turn on events'] as const;

type Draft = {name: string} & (
  | {kind: 'web' | 'widget' | 'api' | 'vapi'}
  | ({kind: 'slack'} & SlackFields)
  | ({kind: 'gmail'} & GmailFields)
  | ({kind: 'telegram'} & TelegramFields)
);

function ready(draft: Draft, error: string) {
  if (!draft.name.trim() || error) return false;
  if (draft.kind === 'slack') return !!draft.token.trim() && !!draft.secret.trim();
  if (draft.kind === 'gmail') return !!draft.address.trim() && !!draft.password.trim();
  if (draft.kind === 'telegram') return !!draft.token.trim();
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
  // Slack takes three screens: make the app, paste its keys, then give it the event URL the new channel got.
  const [installed, setInstalled] = useState(false);
  const [connected, setConnected] = useState<SlackChannel | null>(null);
  // Vapi ends on a screen with the address and the new key, which is shown only there.
  const [phone, setPhone] = useState<{channel: VapiChannel; key: string | null; error: string} | null>(null);

  function changeOpen(next: boolean) {
    if (save.saving) return;
    setOpen(next);
    // A connected channel is handed over once its last step is closed, since that opens its page.
    const added = connected ?? phone?.channel;
    if (!next && added) onAdded(added);
    setConnected(null);
    setPhone(null);
    setInstalled(false);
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
    else setDraft({kind, name});
  }

  const allowed = draft?.kind === 'slack' ? parseUsers(draft.people)
    : draft?.kind === 'gmail' ? parseSenders(draft.people)
      : draft?.kind === 'telegram' ? parseTelegramUsers(draft.people) : {users: [], error: ''};
  const connect = draft?.kind === 'slack' || draft?.kind === 'gmail' || draft?.kind === 'telegram';
  const label = draft && CHANNEL_TYPES[draft.kind].label;
  const slackStep = draft?.kind !== 'slack' ? null : connected ? 2 : installed ? 1 : 0;
  const title = !draft ? 'Add a channel' : connected ? 'Slack connected' : phone ? 'Connect it in Vapi' : connect ? `Connect ${label}` : `Name your ${label} channel`;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (slackStep === 0) return setInstalled(true);
    if (slackStep === 2 || phone) return;
    if (!draft || !ready(draft, allowed.error)) return;
    void save.run(async () => {
      const name = draft.name.trim();
      if (draft.kind === 'slack') {
        const channel = await connectSlack(orgId, {name, botToken: draft.token.trim(), signingSecret: draft.secret.trim(), allowedUsers: allowed.users});
        setConnected(channel as SlackChannel);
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
          setPhone({channel: {...channel, keys: [saved]}, key, error: ''});
        } catch (caught) {
          // The channel exists by now, so adding it again would fail on its name.
          setPhone({channel, key: null, error: errorMessage(caught)});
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
        description={!draft ? 'Each channel has its own name, version and switch. You can add more than one of each kind.'
          : connected ? 'One last step in Slack, so messages reach AskBase.'
          : phone ? 'Copy these into Vapi. All but the key stay on the channel’s page.'
          : connect ? 'Credentials are encrypted and cannot be shown again.' : 'New channels start off. Turn one on when it is set up.'}
        closeDisabled={save.saving}
        footer={!draft ? (
          <SheetClose asChild><Button variant="outline">Cancel</Button></SheetClose>
        ) : connected || phone ? (
          <Button onClick={() => changeOpen(false)}>Done</Button>
        ) : (
          <>
            <Button variant="outline" disabled={save.saving} onClick={() => { if (slackStep === 1) setInstalled(false); else setDraft(null); save.reset(); }}>Back</Button>
            {slackStep === 0 ? (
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
              {slackStep !== null && <StepProgress key={slackStep} steps={SLACK_STEPS} current={slackStep} />}
              {slackStep === 0 ? <SlackCreateSteps /> : connected ? <SlackEventSteps webhookUrl={connected.webhookUrl} /> : phone ? <VapiConnectSteps channel={phone.channel} apiKey={phone.key} error={phone.error} /> : (
                <>
                  <Field label="Name" info="Shown in the channel list and in Conversations. Each name is used once.">
                    {props => <Input {...props} autoFocus required maxLength={MAX_CHANNEL_NAME} value={draft.name} onChange={event => setDraft({...draft, name: event.target.value})} />}
                  </Field>
                  {draft.kind === 'slack' && <SlackConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />}
                  {draft.kind === 'telegram' && <TelegramConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />}
                  {draft.kind === 'gmail' && <GmailConnectionFields value={draft} error={allowed.error} onChange={patch => setDraft({...draft, ...patch})} />}
                </>
              )}
              {save.error && <Alert tone="danger" title={connect ? `${label} was not connected` : undefined}>{save.error}</Alert>}
            </fieldset>
          </form>
        ) : (
          <ul className="space-y-2">
            {CHANNEL_KINDS.map((option) => {
              const {label, about} = CHANNEL_TYPES[option];
              return (
                <li key={option}>
                  <SheetChoice logo={<ChannelIcon kind={option} size="lg" />} label={label} description={about} autoFocus={option === previous} onSelect={() => choose(option)} />
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
