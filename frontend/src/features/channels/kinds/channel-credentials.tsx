import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {replaceChannelCredentials, type Channel, type CredentialKey, type GmailChannel, type SlackChannel, type TelegramChannel} from '@/lib/api';
import {Field} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {ChannelSection} from '../channel-section';
import {useSectionSave} from '../use-section-save';

type ConnectedChannel = SlackChannel | GmailChannel | TelegramChannel;

const CREDENTIALS: Record<ConnectedChannel['kind'], {description: string; fields: readonly {key: CredentialKey; label: string}[]}> = {
  slack: {
    description: 'Replace both values for the same Slack app. AskBase checks the bot token. The next signed event checks the signing secret.',
    fields: [{key: 'bot_token', label: 'New bot token'}, {key: 'signing_secret', label: 'New signing secret'}],
  },
  gmail: {
    description: 'AskBase checks the new app password for this address before saving. The inbox position stays the same.',
    fields: [{key: 'app_password', label: 'New app password'}],
  },
  telegram: {
    description: 'Paste a new token for the same bot after replacing it in BotFather. AskBase checks it before saving.',
    fields: [{key: 'bot_token', label: 'New bot token'}],
  },
};

export function ChannelCredentials({channel, onChanged}: {
  channel: ConnectedChannel;
  onChanged: (channel: Channel) => void;
}) {
  const org = useOrgId();
  const save = useSectionSave();
  const [values, setValues] = useState<Partial<Record<CredentialKey, string>>>({});
  const {description, fields} = CREDENTIALS[channel.kind];
  return (
    <ChannelSection
      title="Credentials"
      description={description}
      save={save}
      dirty={fields.some(({key}) => values[key])}
      canSave={fields.every(({key}) => values[key]?.trim())}
      onSave={() => void save.run(async () => {
        const credentials = Object.fromEntries(fields.map(({key}) => [key, values[key]?.trim()]));
        onChanged(await replaceChannelCredentials(org, channel.id, credentials));
        setValues({});
      })}
      onDiscard={() => { setValues({}); save.reset(); }}
    >
      {fields.map(({key, label}) => (
        <Field key={key} label={label}>
          {props => <PasswordInput {...props} autoComplete="off" value={values[key] ?? ''} onChange={event => { setValues({...values, [key]: event.target.value}); save.edited(); }} />}
        </Field>
      ))}
    </ChannelSection>
  );
}
