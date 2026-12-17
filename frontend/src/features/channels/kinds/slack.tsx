import {Play, RotateCw} from 'lucide-react';
import {useState} from 'react';
import {Elapsed, type TestState} from '@/features/settings/connection-test';
import {useOrgId} from '@/features/organizations/organization-context';
import {connectSlack, disconnectSlack, errorMessage, testSlack, updateChannel, type Channel, type SlackChannel, type SlackIdentity} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {SheetClose} from '@/ui/sheet';
import {toast} from '@/ui/toast';
import {ChannelDrawer} from '../channel-drawer';
import {CopyField} from '../copy-field';
import {parseUsers, sameUsers} from '../slack-users';

const SCOPES = 'app_mentions:read, im:history and chat:write';

/**
 * Slack. Not connected yet, the drawer takes the bot token, the signing secret and the people the assistant may answer.
 * Both secrets are write-only: once saved they are never shown again, so changing them means connecting again.
 */
export function SlackDrawer({channel, onChanged, onReload}: {channel: SlackChannel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  return channel.status === 'setup'
    ? <ConnectSlack channel={channel} onChanged={onChanged} />
    : <ConnectedSlack channel={channel} onChanged={onChanged} onReload={onReload} />;
}

function ConnectSlack({channel, onChanged}: {channel: SlackChannel; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [token, setToken] = useState('');
  const [secret, setSecret] = useState('');
  const [people, setPeople] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const parsed = parseUsers(people);
  const ready = !!token.trim() && !!secret.trim() && !parsed.error;

  async function connect() {
    if (saving || !ready) return;
    setSaving(true);
    setError('');
    try {
      onChanged(await connectSlack(orgId, {botToken: token.trim(), signingSecret: secret.trim(), allowedUsers: parsed.users}));
      setToken('');
      setSecret('');
      toast('Slack connected. Add the event URL in your Slack app.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ChannelDrawer
      title="Slack"
      description="Answer direct messages and mentions in Slack from the people you allow."
      channel={channel}
      footer={
        <>
          <SheetClose asChild><Button variant="outline" disabled={saving}>Close</Button></SheetClose>
          <Button loading={saving} disabled={!ready} onClick={() => void connect()}>Connect Slack</Button>
        </>
      }
    >
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
        <p className="text-xs text-muted">
          Create a Slack app with the bot scopes {SCOPES}, then install it to your workspace. Paste its credentials below. They are stored encrypted and cannot be shown again.
        </p>
        <Field label="Bot token" hint="Bot User OAuth Token, starting with xoxb-.">
          {(props) => <PasswordInput {...props} value={token} autoComplete="off" placeholder="xoxb-…" onChange={(event) => setToken(event.target.value)} />}
        </Field>
        <Field label="Signing secret" hint="Found under Basic Information in your Slack app.">
          {(props) => <PasswordInput {...props} value={secret} autoComplete="off" onChange={(event) => setSecret(event.target.value)} />}
        </Field>
        <Field label="Allowed Slack users" error={parsed.error || undefined} hint="Slack member ids, separated by commas. The assistant answers only these people.">
          {(props) => <Input {...props} value={people} autoComplete="off" placeholder="U012ABCDEF, U034GHIJKL" onChange={(event) => setPeople(event.target.value)} />}
        </Field>
        {error && <Alert tone="danger" title="Slack was not connected">{error}</Alert>}
      </form>
    </ChannelDrawer>
  );
}

function ConnectedSlack({channel, onChanged, onReload}: {channel: SlackChannel; onChanged: (channel: Channel) => void; onReload: () => void}) {
  const orgId = useOrgId();
  const [text, setText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const [test, setTest] = useState<TestState>({status: 'idle'});
  const [identity, setIdentity] = useState<SlackIdentity | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  const shown = text ?? channel.allowedUsers.join(', ');
  const parsed = parseUsers(shown);
  const dirty = !!parsed.error || !sameUsers(parsed.users, channel.allowedUsers);
  const testing = test.status === 'testing';

  async function save() {
    if (saving || parsed.error || !dirty) return;
    setSaving(true);
    setError('');
    try {
      onChanged(await updateChannel(orgId, 'slack', {allowedUsers: parsed.users}));
      setText(null);
      setJustSaved(true);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function runTest() {
    if (testing) return;
    setTest({status: 'testing', started: Date.now()});
    try {
      setIdentity(await testSlack(orgId));
      setTest({status: 'success'});
    } catch (caught) {
      setTest({status: 'failed', message: errorMessage(caught)});
    } finally {
      // The test records the outcome on the row, so the list shows whether it needs attention.
      onReload();
    }
  }

  async function remove() {
    if (removing) return;
    setRemoving(true);
    setError('');
    try {
      await disconnectSlack(orgId);
      toast('Slack disconnected');
      onReload();
    } catch (caught) {
      setError(errorMessage(caught));
      setRemoving(false);
    }
  }

  return (
    <ChannelDrawer
      title="Slack"
      description="Answer direct messages and mentions in Slack from the people you allow."
      channel={channel}
      footer={
        <>
          <span role="status" className="mr-auto text-xs text-muted">{dirty ? 'Unsaved changes' : justSaved ? 'Saved' : ''}</span>
          {dirty ? (
            <Button variant="ghost" disabled={saving} onClick={() => { setText(null); setError(''); }}>Discard changes</Button>
          ) : (
            <SheetClose asChild><Button variant="outline">Close</Button></SheetClose>
          )}
          <Button variant={dirty ? 'primary' : 'outline'} loading={saving} disabled={!!parsed.error || !dirty} onClick={() => void save()}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {channel.status === 'attention' && channel.error && <Alert tone="warning" title="Slack needs attention">{channel.error}</Alert>}
        {channel.webhookUrl ? (
          <CopyField label="Event URL" value={channel.webhookUrl} hint="In your Slack app, open Event Subscriptions, turn them on, paste this as the Request URL and subscribe to app_mention and message.im." />
        ) : (
          <Alert tone="warning" title="No public address">
            Set ASKBASE_PUBLIC_URL to the HTTPS address of this installation and restart AskBase. The event URL for Slack appears here once it is set.
          </Alert>
        )}
        <Field label="Allowed Slack users" error={parsed.error || undefined} hint="Slack member ids, separated by commas. The assistant answers only these people, and Slack cannot be turned on without one.">
          {(props) => <Input {...props} value={shown} autoComplete="off" placeholder="U012ABCDEF, U034GHIJKL" onChange={(event) => { setText(event.target.value); setJustSaved(false); }} />}
        </Field>
        <section aria-label="Connection test" className="space-y-3 border-y border-border py-4">
          <div className="flex items-center gap-3">
            <p className="mr-auto text-xs text-muted">Ask Slack who the saved bot token belongs to.</p>
            <Button variant="outline" className="min-w-36" loading={testing} onClick={() => void runTest()}>
              {testing ? 'Testing…' : test.status === 'failed' ? <><RotateCw aria-hidden /> Try again</> : <><Play aria-hidden /> Test connection</>}
            </Button>
          </div>
          {test.status === 'testing' && <Alert title="Testing Slack" action={<Elapsed started={test.started} />}>Asking Slack to confirm the bot token.</Alert>}
          {test.status === 'success' && identity && <Alert tone="success" title="Connection verified">Connected as {identity.bot} in {identity.team}.</Alert>}
          {test.status === 'failed' && <Alert tone="danger" title="Slack connection test failed">{test.message}</Alert>}
        </section>
        <Button variant="ghost" loading={removing} disabled={testing || saving} onClick={() => (confirm ? void remove() : setConfirm(true))}>
          {removing ? 'Disconnecting…' : confirm ? 'Confirm disconnect and remove credentials' : 'Disconnect'}
        </Button>
        {error && <Alert tone="danger" title="Changes were not saved">{error}</Alert>}
      </div>
    </ChannelDrawer>
  );
}
