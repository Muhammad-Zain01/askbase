import {useState} from 'react';
import {connect, disconnect, testConnection, usesQuery, type WebTool, type Integration} from '@/lib/api/tools';
import {errorMessage} from '@/lib/api';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {toast} from '@/ui/toast';
import {AllowedWebsites} from './allowed-websites';
import {ConnectionTest, type TestState} from './connection-test';
import {websiteFields, websiteList} from './website-fields';

/** A web provider's connection: key, allowed websites, a test and disconnecting. */
export function ConnectionEditor({item, reload, close, onBusy, inDrawer = false}: {
  /** In the Integrations drawer the next step is a link to Tools. */
  inDrawer?: boolean;
  item: Integration;
  reload: () => void;
  close: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const org = useOrgId();
  const [key, setKey] = useState('');
  const [restricted, setRestricted] = useState(item.restrict_websites);
  const [sites, setSites] = useState(() => websiteFields(item.origins));
  const [capability, setCapability] = useState<WebTool>('scraper');
  const [url, setUrl] = useState(item.origins[0] ?? '');
  const [pending, setPending] = useState<'save' | 'disconnect' | null>(null);
  const [test, setTest] = useState<TestState>({status: 'previous'});
  const busy = pending !== null || test.status === 'testing';
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const {origins, invalid} = restricted ? websiteList(sites) : {origins: item.origins, invalid: false};
  const edited = !!key.trim() || restricted !== item.restrict_websites || invalid || origins.join(',') !== item.origins.join(',');

  async function submit(action: 'save' | 'test' | 'disconnect') {
    if (busy) return;
    onBusy?.(true);
    if (action === 'test') setTest({status: 'testing', started: Date.now()});
    else setPending(action);
    setError('');
    setConfirm(false);
    try {
      if (action === 'save') {
        await connect(org, item.id, key, {origins, restrict_websites: restricted});
        setKey('');
        setTest({status: 'idle'});
        setCapability('scraper');
        setUrl(origins[0] ?? '');
        setSites(websiteFields(origins));
      } else if (action === 'test') {
        await testConnection(org, item.id, url.trim(), capability);
        setTest({status: 'success'});
      } else {
        await disconnect(org, item.id);
        close();
        toast('Integration disconnected');
      }
    } catch (e) {
      if (action === 'test') setTest({status: 'failed', message: errorMessage(e)});
      else setError(errorMessage(e));
    } finally {
      onBusy?.(false);
      setPending(null);
      reload();
    }
  }

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      <Field label="API key" hint={item.connected ? 'Leave blank to keep the encrypted key.' : 'Stored encrypted for this organization.'}>
        {(props) => (
          <PasswordInput
            {...props}
            value={key}
            autoComplete="new-password"
            placeholder={item.connected ? 'Key saved' : 'Enter API key'}
            onChange={(e) => setKey(e.target.value)}
          />
        )}
      </Field>
      <AllowedWebsites enabled={restricted} toggle={setRestricted} fields={sites} onChange={setSites} />
      <div className="space-y-2">
        <p className="text-xs text-muted">
          {item.verified ? 'Saving changes disables the capabilities using this connection. Test it again before re-enabling them.'
            : item.connected ? 'Test a public page below to verify the connection.' : 'Save your key, then test a public page. The test may use credits.'}
        </p>
        <Button loading={pending === 'save'} disabled={busy || !edited || invalid || (!item.connected && !key.trim())} onClick={() => void submit('save')}>
          {pending === 'save' ? 'Saving…' : 'Save connection'}
        </Button>
      </div>
      {item.connected && (
        <>
          <ConnectionTest
            item={item}
            inline={!inDrawer}
            edited={edited}
            state={test}
            capability={capability}
            onSelect={(value) => {
              setCapability(value);
              setUrl(usesQuery(value) ? '' : item.origins[0] ?? '');
              setTest({status: 'idle'});
            }}
            url={url}
            onChange={(value) => {
              setUrl(value);
              setTest({status: 'idle'});
            }}
            onTest={() => void submit('test')}
          />
          <Button variant="ghost" loading={pending === 'disconnect'} disabled={busy} onClick={() => (confirm ? void submit('disconnect') : setConfirm(true))}>
            {pending === 'disconnect' ? 'Disconnecting…' : confirm ? 'Confirm disconnect and remove key' : 'Disconnect'}
          </Button>
        </>
      )}
      {!inDrawer && item.verified && !edited && test.status !== 'failed' && (
        <Button variant="outline" onClick={close}>Continue to capabilities</Button>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </fieldset>
  );
}
