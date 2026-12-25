import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {testGmail, updateChannel, type Channel, type GmailChannel} from '@/lib/api';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {useSectionSave} from '../use-section-save';
import {Instructions, OutsideLink, Term} from '../setup-steps';
import {parseAddresses, parseSenders} from '../senders';
import {sameUsers} from '../slack-users';
import {ChannelCredentials} from './channel-credentials';
import {ConnectionTestSection} from './connection-test';

const SENDERS_HINT = 'Separate email addresses or domains like @example.com with commas. Leave this blank to answer everyone who emails this account.';
const ADDRESSES_HINT = 'Only mail sent to these addresses is answered, and each reply comes from the address the person wrote to. Leave this blank to answer all mail in this inbox.';
const ADDRESSES_INFO = 'Add each address in Gmail first, under Settings → Accounts → Send mail as, and verify it. Gmail replaces an address it has not verified with the account’s own.';

export function GmailConnection({channel, onChanged, onReload}: {channel: GmailChannel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  const orgId = useOrgId();
  return (
    <>
      <ChannelPanel title="Account" description="AskBase checks the inbox about once a minute and replies in the same thread.">
        <p className="text-sm">
          Signed in as <span className="font-mono break-all">{channel.address}</span>.
        </p>
      </ChannelPanel>
      <ChannelCredentials channel={channel} onChanged={onChanged} />
      <ConnectionTestSection
        provider="Gmail"
        ask="Sign in to Gmail with the saved app password."
        progress="Signing in to read and send mail."
        run={async () => `Signed in as ${(await testGmail(orgId, channel.id)).address}.`}
        onTested={onReload}
      />
    </>
  );
}

export function GmailSettings({channel, onChanged}: {channel: GmailChannel; onChanged: (channel: Channel) => void}) {
  return (
    <>
      <AllowedSenders channel={channel} onChanged={onChanged} />
      <AnswerAddresses channel={channel} onChanged={onChanged} />
      <SenderName channel={channel} onChanged={onChanged} />
    </>
  );
}

function AllowedSenders({channel, onChanged}: {channel: GmailChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = text ?? channel.allowedUsers.join(', ');
  const parsed = parseSenders(shown);
  const dirty = !!parsed.error || !sameUsers(parsed.users, channel.allowedUsers);
  return (
    <ChannelSection
      title="Allowed senders"
      single
      dirty={dirty}
      canSave={!parsed.error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {allowedUsers: parsed.users})); setText(null); })}
      onDiscard={() => { setText(null); save.reset(); }}
    >
      <Field label="Allowed senders" optional error={parsed.error || undefined} hint={SENDERS_HINT}>
        {(props) => <Input {...props} value={shown} autoComplete="off" placeholder="ann@example.com, @example.org" onChange={(event) => { setText(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}

function AnswerAddresses({channel, onChanged}: {channel: GmailChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = text ?? channel.answerAddresses.join(', ');
  const parsed = parseAddresses(shown);
  const dirty = !!parsed.error || !sameUsers(parsed.users, channel.answerAddresses);
  return (
    <ChannelSection
      title="Addresses to answer"
      single
      dirty={dirty}
      canSave={!parsed.error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {answerAddresses: parsed.users})); setText(null); })}
      onDiscard={() => { setText(null); save.reset(); }}
    >
      <Field label="Your addresses" optional info={ADDRESSES_INFO} error={parsed.error || undefined} hint={ADDRESSES_HINT}>
        {(props) => <Input {...props} value={shown} autoComplete="off" placeholder="hi@example.com, support@example.com" onChange={(event) => { setText(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}

function SenderName({channel, onChanged}: {channel: GmailChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const save = useSectionSave();
  const name = (text ?? channel.senderName).trim();
  return (
    <ChannelSection
      title="Sender name"
      single
      dirty={name !== channel.senderName}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {senderName: name})); setText(null); })}
      onDiscard={() => { setText(null); save.reset(); }}
    >
      <Field label="Sender name" optional info="The name set in Gmail is not added to these replies, so enter it here too." hint="Shown beside the address on every reply. Leave this blank to show the address alone.">
        {(props) => <Input {...props} value={text ?? channel.senderName} maxLength={80} autoComplete="off" placeholder="Example Support" onChange={(event) => { setText(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}

export interface GmailFields {
  address: string;
  password: string;
  people: string;
}

export function GmailConnectionFields({value, error, onChange}: {
  value: GmailFields;
  error: string;
  onChange: (patch: Partial<GmailFields>) => void;
}) {
  const {address, password, people} = value;
  return (
    <>
      <Instructions items={[
        {title: 'Use a separate Gmail account', body: <p>AskBase replies to mail in this inbox, so do not use your personal one.</p>},
        {title: 'Turn on 2-Step Verification', body: <p>Sign in as that account and open <OutsideLink href="https://myaccount.google.com/security">Google Account → Security</OutsideLink>.</p>},
        {title: 'Create an app password', body: <p>Open <OutsideLink href="https://myaccount.google.com/apppasswords">App passwords</OutsideLink>, name it <Term>AskBase</Term> and copy the 16 letters Google shows.</p>},
        {title: 'Connect it below', body: <p>AskBase checks for new mail about once a minute and replies in the same thread. It skips mail already in the inbox.</p>},
      ]} />
      <Field label="Gmail address" info="The account the assistant reads and answers from. An address can be connected once.">
        {(props) => <Input {...props} type="email" value={address} autoComplete="off" placeholder="assistant@gmail.com" onChange={(event) => onChange({address: event.target.value})} />}
      </Field>
      <Field label="App password" info="The 16 letters Google shows, with or without spaces.">
        {(props) => <PasswordInput {...props} value={password} autoComplete="off" onChange={(event) => onChange({password: event.target.value})} />}
      </Field>
      <Field label="Allowed senders" optional error={error || undefined} hint={SENDERS_HINT}>
        {(props) => <Input {...props} value={people} autoComplete="off" placeholder="ann@example.com, @example.org" onChange={(event) => onChange({people: event.target.value})} />}
      </Field>
    </>
  );
}
