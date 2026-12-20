import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {testSlack, updateChannel, type Channel, type SlackChannel} from '@/lib/api';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {ChannelPanel, ChannelSection} from '../channel-section';
import {useSectionSave} from '../use-section-save';
import {parseUsers, sameUsers} from '../slack-users';
import {ChannelCredentials} from './channel-credentials';
import {ConnectionTestSection} from './connection-test';
import {SlackEventSteps, SlackKeySteps} from './slack-setup';

const PEOPLE_HINT = 'Separate Slack member IDs with commas. Leave this blank to answer everyone who can message the bot.';

export function SlackSections({channel, onChanged, onReload}: {channel: SlackChannel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  const orgId = useOrgId();
  return (
    <>
      <ChannelPanel title="Set up in Slack" description="Where Slack sends messages for this connection.">
        <div className="space-y-4">
          <SlackEventSteps webhookUrl={channel.webhookUrl} />
        </div>
      </ChannelPanel>
      <AllowedPeople channel={channel} onChanged={onChanged} />
      <ChannelCredentials channel={channel} onChanged={onChanged} />
      <ConnectionTestSection
        provider="Slack"
        ask="Ask Slack who the saved bot token belongs to."
        progress="Asking Slack to confirm the bot token."
        run={async () => {
          const identity = await testSlack(orgId, channel.id);
          return `Connected as ${identity.bot} in ${identity.team}.`;
        }}
        onTested={onReload}
      />
    </>
  );
}

function AllowedPeople({channel, onChanged}: {channel: SlackChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const save = useSectionSave();
  const shown = text ?? channel.allowedUsers.join(', ');
  const parsed = parseUsers(shown);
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
      <Field label="Allowed Slack users" optional error={parsed.error || undefined} hint={PEOPLE_HINT}>
        {(props) => <Input {...props} value={shown} autoComplete="off" placeholder="U012ABCDEF, U034GHIJKL" onChange={(event) => { setText(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}

export interface SlackFields {
  token: string;
  secret: string;
  people: string;
}

export function SlackConnectionFields({value, error, onChange}: {
  value: SlackFields;
  error: string;
  onChange: (patch: Partial<SlackFields>) => void;
}) {
  const {token, secret, people} = value;
  return (
    <>
      <SlackKeySteps />
      <Field label="Bot token" info="Bot User OAuth Token, starting with xoxb-.">
        {(props) => <PasswordInput {...props} value={token} autoComplete="off" placeholder="xoxb-…" onChange={(event) => onChange({token: event.target.value})} />}
      </Field>
      <Field label="Signing secret" info="Found under Basic Information in your Slack app.">
        {(props) => <PasswordInput {...props} value={secret} autoComplete="off" onChange={(event) => onChange({secret: event.target.value})} />}
      </Field>
      <Field label="Allowed Slack users" optional error={error || undefined} hint={`${PEOPLE_HINT} A member ID is on a person’s Slack profile under ⋮ → Copy member ID.`}>
        {(props) => <Input {...props} value={people} autoComplete="off" placeholder="U012ABCDEF, U034GHIJKL" onChange={(event) => onChange({people: event.target.value})} />}
      </Field>
    </>
  );
}
