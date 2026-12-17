import {Plus, X} from 'lucide-react';
import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {addConnector, approveChangedTool, refreshConnector, removeConnector, type Connector, type ConnectorInput, type ConnectionResult, type ParameterType} from '@/lib/api/tools';
import {Checkbox} from '@/ui/checkbox';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {SheetClose, SheetContent} from '@/ui/sheet';
import {toast} from '@/ui/toast';

type Parameter = {id: number; type: ParameterType};
const types: ParameterType[] = ['string', 'integer', 'number', 'boolean'];

function connectionInput(kind: Connector['kind'], form: FormData, rows: Parameter[]): ConnectorInput {
  const read = (key: string) => String(form.get(key) ?? '').trim();
  const base = {name: read('name'), url: read('url'), token: read('token') || undefined, shared_read_only: form.has('shared')};
  if (kind === 'mcp') return {...base, kind};
  const parameters: Record<string, ParameterType> = {};
  const sample: Record<string, number | boolean | string> = {};
  for (const {id, type} of rows) {
    const key = read('key' + id);
    const value = read('sample' + id);
    if (!/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key) || Object.hasOwn(parameters, key)) throw new Error('Use unique parameter names starting with a letter.');
    if (type === 'boolean' && !['true', 'false'].includes(value)) throw new Error('Enter true or false for ' + key + '.');
    if (!value || (type === 'integer' && !Number.isSafeInteger(Number(value))) || (type === 'number' && !Number.isFinite(Number(value)))) {
      throw new Error('Check the sample value for ' + key + '.');
    }
    parameters[key] = type;
    sample[key] = type === 'string' ? value : type === 'boolean' ? value === 'true' : Number(value);
  }
  const fields = read('fields').split(',').map((s) => s.trim());
  if (fields.length > 20 || new Set(fields).size !== fields.length || fields.some((key) => !/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/.test(key))) {
    throw new Error('Choose up to 20 unique field names. Start each with a letter and use only letters, numbers and underscores.');
  }
  return {...base, kind, parameters, sample, description: read('description'), fields};
}

export function ConnectorDrawer({selection, reload, busy, onBusy, close, allowReview = false}: {
  allowReview?: boolean;
  selection: Connector | Connector['kind'];
  reload: () => void;
  busy: boolean;
  onBusy: (value: boolean) => void;
  close: () => void;
}) {
  const org = useOrgId();
  const [rows, setRows] = useState<Parameter[]>([]);
  const [result, setResult] = useState<ConnectionResult>();
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const item = typeof selection === 'string' ? result?.connector : selection;
  const kind = typeof selection === 'string' ? selection : selection.kind;
  const mcp = kind === 'mcp';
  const title = mcp ? 'MCP server' : 'Custom API';

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setError('');
    onBusy(true);
    try {
      await action();
      reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      onBusy(false);
    }
  }

  if (item) {
    return (
      <SheetContent title={item.name} description={title + ' · ' + item.url}
        footer={<SheetClose asChild><Button disabled={busy}>Done</Button></SheetClose>}>
        <div className="space-y-4 text-sm">
          {result && <Alert>Connection saved. Review the results, then use the Draft chat switches on the Tools page.</Alert>}
          {result?.preview && <div><h3 className="mb-2 font-medium">Filtered preview</h3>
            <pre className="max-h-60 overflow-auto rounded-md bg-surface-alt p-3 font-mono text-xs">{JSON.stringify(result.preview, null, 2)}</pre>
          </div>}
          <p className="text-xs text-muted">{mcp ? 'New and changed tools stay off until you enable them in Tools.' : 'Allowed response fields include ' + item.fields.join(', ') + '.'}</p>
          {!item.tools.length && <p role="status">No compatible read-only tools found.</p>}
          {item.tools.map((tool) => (
            <div key={tool.name} className="space-y-2 border-t border-border pt-3">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono break-all">{tool.name}</span>
                {tool.changed && <Badge tone="warning">Definition changed</Badge>}
                <Badge dot tone={tool.enabled ? 'success' : 'neutral'}>{tool.enabled ? 'On' : 'Off'}</Badge>
              </div>
              <p className="break-words text-xs">{tool.description}</p>
              <details><summary className="cursor-pointer text-xs font-medium">Input schema</summary>
                <pre className="mt-2 overflow-auto rounded-md bg-surface-alt p-3 font-mono text-xs">{JSON.stringify(tool.parameters, null, 2)}</pre>
              </details>
              {tool.changed && allowReview && (
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(async () => {
                  await approveChangedTool(org, item, tool.name);
                  toast.success('Updated tool enabled for Draft chat');
                })}>Approve and enable {tool.name}</Button>
              )}
            </div>
          ))}
          {error && <Alert tone="danger">{error}</Alert>}
          {confirm ? (
            <div className="space-y-3 border-t border-border pt-3">
              <p>Disconnect {item.name} and remove its tools and saved credentials?</p>
              <div className="flex gap-2">
                <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>Cancel</Button>
                <Button variant="destructive" loading={busy} onClick={() => void run(async () => {
                  await removeConnector(org, item.id);
                  close();
                  toast.success('Connection removed');
                })}>Disconnect</Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              {mcp && !result && <Button variant="outline" loading={busy} onClick={() => void run(async () => {
                await refreshConnector(org, item.id);
                toast.success('MCP tools refreshed');
              })}>Refresh tools</Button>}
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(true)}>Disconnect</Button>
            </div>
          )}
        </div>
      </SheetContent>
    );
  }

  return (
    <SheetContent title={'Connect ' + title}
      description={mcp ? 'Discover compatible read-only tools over Streamable HTTP.' : 'Test a fixed HTTPS GET endpoint and preview only the fields you select.'}
      footer={<><SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
        <Button type="submit" form="connector" loading={busy}>{mcp ? 'Discover and save' : 'Test and save'}</Button></>}>
      <form id="connector" onChange={() => setError('')} onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        void run(async () => setResult(await addConnector(org, connectionInput(kind, form, rows))));
      }}>
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <Field label="Connection name"><Input name="name" required maxLength={48} pattern="[a-zA-Z0-9][a-zA-Z0-9 ._\(\)\-]*" title="Start with a letter or number. Use letters, numbers, spaces, dots, underscores, parentheses or hyphens." placeholder={mcp ? 'Support' : 'Order status'} /></Field>
          <Field label="Endpoint URL" hint="Use public HTTPS without query parameters, credentials or fragments.">
            <Input name="url" type="url" required maxLength={1000} placeholder={mcp ? 'https://example.org/mcp' : 'https://example.org/orders'} />
          </Field>
          {mcp && <p className="text-xs text-muted">Only tools marked read-only with supported text, number or boolean inputs can be added.</p>}
          <Field label="Bearer token" optional hint="Use a shared read-only credential. Never enter a personal token.">
            <Input name="token" type="password" maxLength={2048} autoComplete="new-password" />
          </Field>
          {!mcp && <>
            <Field label="When to use this tool"><Input name="description" required minLength={3} maxLength={400} placeholder="Look up an order by its number" /></Field>
            <div className="space-y-2">
              <div className="flex items-center justify-between"><span className="text-xs font-medium">Query parameters</span>
                <Button variant="outline" size="sm" disabled={rows.length >= 12} onClick={() => setRows([...rows, {id: (rows.at(-1)?.id ?? 0) + 1, type: 'string'}])}>
                  <Plus aria-hidden />Add parameter
                </Button>
              </div>
              {rows.map(({id, type}, index) => (
                <div key={id} className="flex flex-wrap items-end gap-2">
                  <Field className="min-w-20 flex-1" label="Name"><Input name={'key' + id} required placeholder="number" /></Field>
                  <Field className="w-28" label="Type">{(props) => <Select {...props} value={type}
                    options={types.map((value) => ({value, label: value}))} onValueChange={(value) => {
                      const next = types.find((t) => t === value);
                      if (next) setRows(rows.map((row) => row.id === id ? {...row, type: next} : row));
                    }} />}</Field>
                  <Field className="min-w-20 flex-1" label="Test value"><Input name={'sample' + id} required maxLength={500} /></Field>
                  <Button variant="ghost" size="icon-sm" aria-label={'Remove parameter ' + (index + 1)} onClick={() => setRows(rows.filter((r) => r.id !== id))}><X /></Button>
                </div>
              ))}
            </div>
            <Field label="Allowed response fields" hint="Comma-separated top-level fields. Only text, numbers and booleans are supported.">
              <Input name="fields" required placeholder="status, expected_delivery" />
            </Field>
          </>}
          <label className="flex items-start gap-2 text-xs">
            <Checkbox name="shared" required className="mt-0.5" />
            I trust this read-only service and all members of this organization may access its results.
          </label>
          {error && <Alert tone="danger">{error}</Alert>}
          {busy && <p role="status" className="text-xs">Testing the connection…</p>}
        </fieldset>
      </form>
    </SheetContent>
  );
}
