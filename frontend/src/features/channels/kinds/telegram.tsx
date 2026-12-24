import {ExternalLink} from 'lucide-react';
import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {testTelegram, updateChannel, type Channel, type TelegramChannel} from '@/lib/api';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {CopyField} from '../copy-field';
import {Instructions, OutsideLink, Term} from '../setup-steps';
import {sameUsers} from '../slack-users';
import {parseTelegramUsers} from '../telegram-users';
import {useSectionSave} from '../use-section-save';
import {ChannelCredentials} from './channel-credentials';
import {ConnectionTestSection} from './connection-test';

const PEOPLE_HINT = 'Separate usernames like @ann_lee or numeric user ids with commas. Leave this blank to answer everyone who messages the bot.';
const PEOPLE_INFO = 'A username can be given up and taken by someone else. A numeric user id never changes hands.';

export function TelegramSections({channel, onChanged, onReload}: {channel: TelegramChannel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  const orgId = useOrgId();
  const link = `https://t.me/${channel.username}`;
  return (
    <>
      <ChannelPanel title="Bot" description="AskBase answers text messages in private chats with this bot. It ignores groups, photos, files and voice messages.">
        <CopyField label="Bot link" value={link} hint={!channel.enabled ? 'The bot answers once this channel is on.' : channel.allowedUsers.length ? 'Only the allowed people below get an answer.' : 'Anyone with this link can chat with your assistant.'} />
        <a href={link} target="_blank" rel="noopener" className="text-link inline-flex items-center gap-1 text-sm">
          Open @{channel.username} <ExternalLink aria-hidden className="size-3.5" />
        </a>
      </ChannelPanel>
      <AllowedPeople channel={channel} onChanged={onChanged} />
      <ChannelCredentials channel={channel} onChanged={onChanged} />
      <ConnectionTestSection
        provider="Telegram"
        ask="Check the saved bot token with Telegram."
        progress="Asking Telegram which bot this is."
        run={async () => `Connected as @${(await testTelegram(orgId, channel.id)).username}.`}
        onTested={onReload}
      />
    </>
  );
}

function AllowedPeople({channel, onChanged}: {channel: TelegramChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = text ?? channel.allowedUsers.join(', ');
  const parsed = parseTelegramUsers(shown);
  const dirty = !!parsed.error || !sameUsers(parsed.users, channel.allowedUsers);
  return (
    <ChannelSection
      title="Allowed people"
      dirty={dirty}
      canSave={!parsed.error}
      save={save}
      onSave={() => void save.run(async () => { onChanged(await updateChannel(orgId, channel.id, {allowedUsers: parsed.users})); setText(null); })}
      onDiscard={() => { setText(null); save.reset(); }}
    >
      <PeopleField value={shown} error={parsed.error} onChange={(value) => { setText(value); save.edited(); }} />
    </ChannelSection>
  );
}

function PeopleField({value, error, onChange}: {value: string; error: string; onChange: (value: string) => void}) {
  return (
    <Field label="Allowed Telegram users" optional info={PEOPLE_INFO} error={error || undefined} hint={PEOPLE_HINT}>
      {(props) => <Input {...props} value={value} autoComplete="off" placeholder="@ann_lee, 123456789" onChange={(event) => onChange(event.target.value)} />}
    </Field>
  );
}

export interface TelegramFields {
  token: string;
  people: string;
}

export function TelegramConnectionFields({value, error, onChange}: {
  value: TelegramFields;
  error: string;
  onChange: (patch: Partial<TelegramFields>) => void;
}) {
  return (
    <>
      <Instructions items={[
        {title: 'Open BotFather in Telegram', body: <p>Start a chat with <OutsideLink href="https://t.me/BotFather">@BotFather</OutsideLink>, Telegram’s own bot for making bots.</p>},
        {title: 'Create a bot', body: <p>Send <Term>/newbot</Term>, then choose a name and a username that ends in <Term>bot</Term>.</p>},
        {title: 'Copy the token into the box below', body: <p>Use a bot that no other service answers from. AskBase skips messages sent before you connect it.</p>},
      ]} />
      <Field label="Bot token" info="The line BotFather shows after creating the bot, with a number, a colon and letters.">
        {(props) => <PasswordInput {...props} value={value.token} autoComplete="off" onChange={(event) => onChange({token: event.target.value})} />}
      </Field>
      <PeopleField value={value.people} error={error} onChange={(people) => onChange({people})} />
    </>
  );
}
