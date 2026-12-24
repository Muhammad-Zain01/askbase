import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {Instructions, OutsideLink, Term} from '@/features/channels/setup-steps';
import {useOrgId} from '@/features/organizations/organization-context';
import {appPath} from '@/features/tools/tool-path';
import {errorMessage} from '@/lib/api';
import {checkApp, connectApp, removeConnector, type Connector, type Reach} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {toast} from '@/ui/toast';
import {reachText, type App} from './apps';

const TWENTY = [
  {title: 'Create an API key in Twenty', body: <p>Open <Term>Settings</Term>, go to the API page and choose <Term>Create API key</Term>.</p>},
  {title: 'Limit what the key can do', body: <p>Give the key a role that covers only the records your assistant needs. AskBase can do no more than that role allows.</p>},
  {title: 'Paste the address and key here', body: <p>AskBase checks them with Twenty before it saves anything. <OutsideLink href="https://docs.twenty.com/developers/extend/api">Twenty’s API guide</OutsideLink></p>},
];
const MONID = [
  {title: 'Create an API key in Monid', body: <p>Open <OutsideLink href="https://app.monid.ai/access/api-keys">API keys in Monid</OutsideLink> and create a key. Data tools are paid from your Monid credit.</p>},
  {title: 'Paste the key here', body: <p>AskBase checks it with Monid before it saves anything. The check runs no paid tool.</p>},
];

/** An app with a key, and an address unless it has only one: connecting it, replacing either, testing the saved key and
 * disconnecting. */
export function AppConnection({app, item, reload, close, onBusy}: {
  app: App;
  item?: Connector;
  reload: () => void;
  close: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const org = useOrgId();
  const [url, setUrl] = useState(item?.url ?? '');
  const [key, setKey] = useState('');
  const [pending, setPending] = useState<'save' | 'test' | 'disconnect' | null>(null);
  const [error, setError] = useState<{title: string; text: string}>();
  const [reach, setReach] = useState<Reach>();
  const [confirm, setConfirm] = useState(false);
  const busy = pending !== null;
  const moved = !app.keyOnly && !!item && url.trim().replace(/\/+$/, '') !== item.url;

  async function run(action: 'save' | 'test' | 'disconnect', title: string, task: () => Promise<void>) {
    if (busy) return;
    onBusy?.(true);
    setPending(action);
    setError(undefined);
    setReach(undefined);
    try {
      await task();
    } catch (caught) {
      setError({title, text: errorMessage(caught)});
    } finally {
      onBusy?.(false);
      setPending(null);
      reload();
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void run('save', item ? 'The connection was not changed' : `${app.name} was not connected`, async () => {
      setReach(await connectApp(org, app.id, app.keyOnly ? {api_key: key.trim()} : {url: url.trim(), api_key: key.trim()}, !!item));
      setKey('');
    });
  }

  return (
    <div className="space-y-5">
      {!item && <Instructions items={app.keyOnly ? MONID : TWENTY} />}
      <form onSubmit={save}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          {!app.keyOnly && <Field label="Base URL" hint={<>For Twenty Cloud, use https://api.twenty.com. For your own server, use its public address.</>}
            info="Only the address, without a path. A server on this computer works after an operator adds its address to ASKBASE_LOCAL_SERVICES.">
            {(props) => <Input {...props} type="url" required maxLength={300} value={url} placeholder="https://api.twenty.com" onChange={(event) => { setUrl(event.target.value); setReach(undefined); }} />}
          </Field>}
          <Field label={item ? 'New API key' : 'API key'} hint={item ? 'The saved key cannot be shown. Enter a key to change the connection.' : 'Stored encrypted for this organization and never shown again.'}>
            {(props) => <PasswordInput {...props} required maxLength={2048} autoComplete="new-password" value={key} onChange={(event) => { setKey(event.target.value); setReach(undefined); }} />}
          </Field>
          {moved && <p className="text-xs text-warning">A new address turns this app’s tools off, and saved versions stop using them. Turn them on again and publish a new version.</p>}
          <Button type="submit" variant={item ? 'outline' : 'primary'} loading={pending === 'save'} disabled={(!app.keyOnly && !url.trim()) || !key.trim()}>
            {pending === 'save' ? 'Checking…' : item ? 'Test and save' : `Connect ${app.name}`}
          </Button>
        </fieldset>
      </form>
      {reach && (
        <Alert tone="success" title="Connection verified">
          {app.keyOnly ? `${app.name} is ready in Draft chat.` : reachText(reach)}{' '}
          <Link to={appPath(app.id)} className="text-link" onClick={close}>{app.keyOnly ? 'See its tools' : 'Choose its tools'}</Link>
        </Alert>
      )}
      {error && !confirm && <Alert tone="danger" title={error.title}>{error.text}</Alert>}
      {item && (
        <div className="space-y-3 border-t border-border pt-5">
          {!!item.new_tools && <p className="text-xs text-muted">New tools are available. Test the connection to list them.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" loading={pending === 'test'} disabled={busy}
              onClick={() => void run('test', `${app.name} connection test failed`, async () => setReach(await checkApp(org, app.id)))}>
              {pending === 'test' ? 'Testing…' : 'Test connection'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => { setError(undefined); setConfirm(true); }}>Disconnect</Button>
          </div>
          {confirm && (
            <ConfirmSheet title={`Disconnect ${app.name}?`} description={`This removes the saved key. ${app.keyOnly ? 'Draft chat stops' : 'Draft chat and saved versions stop'} using its tools.`}
              action="Disconnect" busy={pending === 'disconnect'} error={error?.text}
              onClose={() => { setConfirm(false); setError(undefined); }}
              onConfirm={() => void run('disconnect', `${app.name} was not disconnected`, async () => {
                await removeConnector(org, item.id);
                setConfirm(false);
                close();
                toast(`${app.name} disconnected`);
              })} />
          )}
        </div>
      )}
    </div>
  );
}
