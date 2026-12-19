import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {replaceChannelCredentials, type Channel, type GmailChannel, type SlackChannel} from '@/lib/api';
import {Field} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {ChannelSection} from '../channel-section';
import {useSectionSave} from '../use-section-save';

export function ChannelCredentials({channel, onChanged}: {
  channel: SlackChannel | GmailChannel;
  onChanged: (channel: Channel) => void;
}) {
  const org = useOrgId();
  const save = useSectionSave();
  const [token, setToken] = useState('');
  const [secret, setSecret] = useState('');
  const slack = channel.kind === 'slack';
  const clear = () => { setToken(''); setSecret(''); };
  return (
    <ChannelSection
      title="Credentials"
      description={slack
        ? 'Replace both values for the same Slack app. AskBase checks the bot token. The next signed event checks the signing secret.'
        : 'AskBase checks the new app password for this address before saving. The inbox position stays the same.'}
      save={save}
      dirty={!!(token || secret)}
      canSave={!!secret.trim() && (!slack || !!token.trim())}
      onSave={() => void save.run(async () => {
        const credentials = slack ? {bot_token: token.trim(), signing_secret: secret.trim()} : {app_password: secret};
        onChanged(await replaceChannelCredentials(org, channel.id, credentials));
        clear();
      })}
      onDiscard={() => { clear(); save.reset(); }}
    >
      {slack && (
        <Field label="New bot token">
          {props => <PasswordInput {...props} autoComplete="off" value={token} onChange={event => { setToken(event.target.value); save.edited(); }} />}
        </Field>
      )}
      <Field label={slack ? 'New signing secret' : 'New app password'}>
        {props => <PasswordInput {...props} autoComplete="off" value={secret} onChange={event => { setSecret(event.target.value); save.edited(); }} />}
      </Field>
    </ChannelSection>
  );
}
