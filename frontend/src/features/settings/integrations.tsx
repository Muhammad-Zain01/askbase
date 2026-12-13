import {useState} from 'react';
import {Link} from 'react-router';
import {connect, disconnect, getTools, testConnection, type Integration} from '@/lib/api/tools';
import {errorMessage} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {Sheet, SheetContent} from '@/ui/sheet';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';

function ConnectionForm({item, reload, close}: {item: Integration; reload: () => void; close: () => void}) {
  const org = useOrgId();
  const [key, setKey] = useState('');
  const [sites, setSites] = useState(item.origins.join('\n'));
  const [url, setUrl] = useState(item.origins[0] ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const origins = sites.trim().split(/\s+/).filter(Boolean);
  const edited = !!key || sites !== item.origins.join('\n');

  async function submit(action: 'save' | 'test' | 'disconnect') {
    setBusy(true);
    setError('');
    try {
      if (action === 'save') {
        await connect(org, item.id, key, origins);
        setKey('');
        setUrl(origins[0] ?? '');
        setSites(origins.join('\n'));
        toast('Connection saved. Test it before adding the tool.');
      } else if (action === 'test') {
        await testConnection(org, item.id, url);
        toast('Connection verified');
      } else {
        await disconnect(org, item.id);
        close();
        toast('Integration disconnected');
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      reload();
    }
  }

  return (
    <SheetContent title={item.name} description="Read a public web page as Markdown. The provider receives its URL and may charge for each request.">
      <div className="space-y-5">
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
        <Field label="Allowed websites" hint="One HTTPS origin per line. Omit paths, queries and wildcards.">
          {(props) => (
            <Textarea {...props} rows={3} placeholder="https://docs.example.org" value={sites} onChange={(e) => setSites(e.target.value)} />
          )}
        </Field>
        <p className="text-xs text-muted">Saving disables this integration until you test it and add the tool again.</p>
        <Button disabled={busy || !edited || !origins.length || (!item.connected && !key.trim())} onClick={() => void submit('save')}>
          Save connection
        </Button>
        {item.connected && (
          <>
            <Field label="Test page" hint="Use a public page on an allowed site. This test can use one paid request.">
              {(props) => <Input {...props} type="url" value={url} onChange={(e) => setUrl(e.target.value)} />}
            </Field>
            <div className="flex items-center gap-3">
              <Button variant="outline" disabled={edited || busy || !url} onClick={() => void submit('test')}>
                Test connection
              </Button>
              {item.verified && !edited ? (
                <Link to="/tools" className="text-sm underline">
                  Manage in Tools
                </Link>
              ) : null}
            </div>
            {item.tested_at ? (
              <p role="status" className="text-xs text-muted">
                {item.verified ? 'Verified' : 'Test failed'} · {new Date(item.tested_at).toLocaleString()}
              </p>
            ) : null}
            <Button variant="ghost" disabled={busy} onClick={() => (confirm ? void submit('disconnect') : setConfirm(true))}>
              {confirm ? 'Confirm disconnect and remove key' : 'Disconnect'}
            </Button>
          </>
        )}
        {busy ? <p role="status">Working…</p> : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
      </div>
    </SheetContent>
  );
}

export function Integrations() {
  const org = useOrgId();
  const {data, loading, error, reload} = useResource(org, (signal) => getTools(org, signal));
  const [selected, setSelected] = useState('');
  const item = data?.integrations.find((row) => row.id === selected);
  return (
    <Card>
      <CardHeader
        title="Integrations"
        description="Connect and test a service here, then add its tool from the Tools page."
        actions={
          <Link className="text-xs underline" to="/tools">
            Open Tools
          </Link>
        }
      />
      {loading ? (
        <p className="p-4 text-xs" role="status">
          Loading integrations…
        </p>
      ) : null}
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="divide-y divide-border">
        {data?.integrations.map((row) => (
          <div key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <span className="text-sm font-medium">{row.name}</span>
            <Badge dot tone={row.verified ? 'success' : 'neutral'}>
              {row.verified ? 'Verified' : row.connected ? 'Needs test' : 'Not connected'}
            </Badge>
            <Button
              size="sm"
              variant="outline"
              className="ml-auto"
              aria-label={`${row.connected ? 'Manage' : 'Connect'} ${row.name}`}
              onClick={() => setSelected(row.id)}
            >
              {row.connected ? 'Manage' : 'Connect'}
            </Button>
          </div>
        ))}
      </div>
      <Sheet
        open={!!item}
        onOpenChange={(open) => {
          if (!open) setSelected('');
        }}
      >
        {item ? <ConnectionForm key={item.id} item={item} reload={reload} close={() => setSelected('')} /> : null}
      </Sheet>
    </Card>
  );
}
