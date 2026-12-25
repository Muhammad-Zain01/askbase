import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {replaceChannelCredentials, type Channel, type CredentialKey, type GmailChannel, type SlackChannel, type TelegramChannel, type WhatsAppChannel} from '@/lib/api';
import {Field} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {ChannelSection, FieldPair} from '../channel-section';
import {useSectionSave} from '../use-section-save';

type ConnectedChannel = SlackChannel | GmailChannel | TelegramChannel | WhatsAppChannel;

type Replacement = {description: string; fields: readonly {key: CredentialKey; label: string}[]};

const CREDENTIALS: Record<ConnectedChannel['kind'], Replacement> = {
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
  whatsapp: {
    description: 'Paste both values for the same number. AskBase checks them with Meta before saving, then connects the number again.',
    fields: [{key: 'access_token', label: 'New access token'}, {key: 'app_secret', label: 'New app secret'}],
  },
};

const TWILIO: Replacement = {
  description: 'Paste the new auth token of the same Twilio account. AskBase checks it before saving, then connects the number again.',
  fields: [{key: 'auth_token', label: 'New auth token'}],
};

export function ChannelCredentials({channel, onChanged}: {
  channel: ConnectedChannel;
  onChanged: (channel: Channel) => void;
}) {
  const org = useOrgId();
  const save = useSectionSave();
  const [values, setValues] = useState<Partial<Record<CredentialKey, string>>>({});
  const {description, fields} = channel.kind === 'whatsapp' && channel.provider === 'twilio' ? TWILIO : CREDENTIALS[channel.kind];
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
      <FieldPair>
        {fields.map(({key, label}) => (
          <Field key={key} label={label}>
            {props => <PasswordInput {...props} autoComplete="off" value={values[key] ?? ''} onChange={event => { setValues({...values, [key]: event.target.value}); save.edited(); }} />}
          </Field>
        ))}
      </FieldPair>
    </ChannelSection>
  );
}
