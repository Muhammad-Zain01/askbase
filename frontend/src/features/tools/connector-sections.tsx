import {useState} from 'react';
import {useNavigate} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {approveChangedTool, suspendConnector, refreshConnector, removeConnector, replaceCredentials, switchTool, type Connector} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {ModelInstructions} from './model-instructions';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {toast} from '@/ui/toast';

/** What the service returned when it was connected: shown once, on the page the connection opens. */
export function PreviewSection({preview}: {preview: Record<string, unknown>}) {
  return (
    <Card>
      <section aria-label="Filtered preview">
        <CardHeader title="Filtered preview" description="Connection saved. Review the results, then switch its operations on in Tools." />
        <pre className="m-(--pad) max-h-60 overflow-auto rounded-md bg-surface-alt p-3 font-mono text-xs">{JSON.stringify(preview, null, 2)}</pre>
      </section>
    </Card>
  );
}

/**
 * The operations of one connection: each with its description and input schema, whether Draft chat can use it, and,
 * when its definition changed, the review that approves and turns it on again.
 */
export function OperationsSection({item, reload}: {item: Connector; reload: () => void}) {
  const org = useOrgId();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function run(name: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(name);
    setError('');
    try {
      await action();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy('');
      reload();
    }
  }

  return (
    <Card>
      <section aria-label="Operations">
        <CardHeader title="Operations"
          description={item.kind !== 'api' ? 'New and changed tools stay off until you review and enable them.' : 'Allowed response fields include ' + item.fields.join(', ') + '.'} />
        <div className="space-y-4 p-(--pad) text-sm">
          {item.suspended && <Alert tone="warning">Suspended for Draft and published versions.</Alert>}
          {item.sources?.map(s => <details className="break-words" key={s.name}>
            <summary className="focus-ring cursor-pointer">{s.name} · {s.effect}</summary>
            <p>{s.reason}</p><p>{s.description}</p>
            <pre className="overflow-auto text-xs">{JSON.stringify(s.parameters, null, 2)}</pre>
            <p className="break-all font-mono text-xs">{s.digest}</p>
          </details>)}
          {!item.tools.length && <p role="status">No configured tools yet.</p>}
          {item.tools.map((tool) => (
            <div key={tool.name} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
              <div className="flex flex-wrap items-center gap-2"><span className="break-all font-mono">{tool.name}</span>
                {tool.method && <Badge>{tool.method}</Badge>}
                {tool.changed && <Badge tone="warning">Definition changed</Badge>}
                <Badge dot tone={tool.enabled ? 'success' : 'neutral'}>{tool.enabled ? 'On' : 'Off'}</Badge>
              </div>
              <p className="break-words text-xs">{tool.description}</p>
              <details><summary className="cursor-pointer text-xs font-medium">Input schema</summary>
                <pre className="mt-2 overflow-auto rounded-md bg-surface-alt p-3 font-mono text-xs">{JSON.stringify(tool.parameters, null, 2)}</pre>
              </details>
              <div className="flex flex-wrap gap-2">
                <ModelInstructions key={item.id + item.revision} connector={item} name={tool.name} label={tool.name}
                  saved={tool.instructions} description={tool.description} reload={reload} disabled={!!busy} />
                {tool.changed ? (
                  <Button size="sm" variant="outline" loading={busy === tool.name} disabled={!!busy} onClick={() => void run(tool.name, async () => {
                    await approveChangedTool(org, item, tool.name);
                    toast.success('Updated tool enabled for Draft chat');
                  })}>Approve and enable {tool.name}</Button>
                ) : (
                  <Button size="sm" variant="outline" loading={busy === tool.name} disabled={!!busy}
                    aria-label={(tool.enabled ? 'Turn off ' : 'Turn on ') + item.name + ' ' + tool.name}
                    onClick={() => void run(tool.name, () => switchTool(org, tool.name, !tool.enabled, item))}>
                    {tool.enabled ? 'Turn off' : 'Turn on'} in Draft chat
                  </Button>
                )}
              </div>
            </div>
          ))}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      </section>
    </Card>
  );
}

/**
 * New secrets for the same connection, so rotating a key keeps its operations and every version that uses them. The
 * saved values are never shown; all of them are entered again.
 */
export function CredentialsSection({item, reload}: {item: Connector; reload?: () => void}) {
  const org = useOrgId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mcp = item.kind !== 'api' && !item.headers.length;
  if (!mcp && !item.headers.length) return null;

  async function replace(element: HTMLFormElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    const form = new FormData(element);
    const read = (name: string) => String(form.get(name) ?? '').trim();
    try {
      await replaceCredentials(org, item.id, mcp ? {token: read('token')} : {headers: Object.fromEntries(item.headers.map((name) => [name, read(name)]))});
      element.reset();
      reload?.();
      toast.success('Credentials replaced');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <section aria-label="Credentials">
        <CardHeader title="Credentials" info="Replacing credentials requires a new scope review for remote tools." />
        <form className="space-y-3 p-(--pad) text-sm" onChange={() => setError('')} onSubmit={(event) => { event.preventDefault(); void replace(event.currentTarget); }}>
          {(mcp ? ['token'] : item.headers).map((name) => (
            <Field key={name} label={mcp ? 'New bearer token' : name}>
              <Input name={name} type="password" required maxLength={2048} autoComplete="new-password" />
            </Field>
          ))}
          {error && <Alert tone="danger">{error}</Alert>}
          <Button type="submit" variant="outline" loading={busy}>Replace credentials</Button>
        </form>
      </section>
    </Card>
  );
}

/** Refreshing an MCP server's tools and disconnecting, which removes the connection, its operations and its credential. */
export function ConnectionSection({item, reload}: {item: Connector; reload: () => void}) {
  const org = useOrgId();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <section aria-label="Connection">
        <CardHeader title="Connection" info="The endpoint and its operations are fixed. To change them, disconnect and connect again." />
        <div className="space-y-3 p-(--pad) text-sm">
          <p className="break-all font-mono text-xs">{item.url}</p>
          {item.headers.length > 0 && <p className="text-xs text-muted">Secret headers: {item.headers.join(', ')}. Their values are never shown.</p>}
          {confirm ? (
            <>
              {item.tools.length > 0 && <p className="break-words">Affected tools in Draft and versions include {item.tools.map(t => t.label ?? t.name).join(', ')}.</p>}
              <p>Disconnect {item.name} and remove its tools and saved credentials?</p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</Button>
                <Button variant="destructive" loading={busy} onClick={() => void run(async () => {
                  await removeConnector(org, item.id);
                  toast.success('Connection removed');
                  void navigate('/tools', {replace: true});
                })}>Disconnect</Button>
              </div>
            </>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
                await suspendConnector(org, item);
                reload();
              })}>{item.suspended ? 'Resume connection' : 'Suspend connection'}</Button>
              {item.kind === 'mcp' && (
                <Button variant="outline" loading={busy} onClick={() => void run(async () => {
                  await refreshConnector(org, item.id);
                  toast.success('MCP tools refreshed');
                  reload();
                })}>Refresh tools</Button>
              )}
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(true)}>Disconnect</Button>
            </div>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      </section>
    </Card>
  );
}
