import {ChevronDown, Plus, X} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {useNavigate} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {probeMcp, addConnector, METHODS, type Connector, type Method} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {connectionInput, PARAMETER_TYPES, sendsBody, type Parameter} from './connection-input';
import {ResponseFields} from './response-fields';
import {connectorPath} from './tool-path';

/**
 * Connects an MCP server or a Custom API: the details, a test of the service, and the preview of what it returns. On
 * success the new connection's own page opens, with the preview, where its operations are reviewed and switched on.
 */
export function ConnectorForm({id, kind, method, setMethod, busy, setBusy}: {
  id: string;
  kind: Connector['kind'];
  method: Method;
  setMethod: (method: Method) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const org = useOrgId();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Parameter[]>([]);
  const [headers, setHeaders] = useState<number[]>([]);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof probeMcp>>>();
  const mcp = kind === 'mcp';

  async function connect(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const input = connectionInput(kind, form, {method, parameters: rows, headers});
      if (input.kind === 'mcp' && !preview) {
        setPreview(await probeMcp(org, input));
        setBusy(false);
        return;
      }
      const result = await addConnector(org, input.kind === 'mcp' ? {...input, preview: preview?.preview} : input);
      void navigate(connectorPath(result.connector), {state: {preview: result.preview}});
    } catch (caught) {
      setPreview(undefined);
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <form id={id}
      onInvalidCapture={event => {
        const section = event.target instanceof Element && event.target.closest('details');
        if (section) section.open = true;
      }}
      onChange={() => { setError(''); setPreview(undefined); }}
      onSubmit={event => { event.preventDefault(); void connect(new FormData(event.currentTarget)); }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <Field label="Connection name"><Input autoFocus name="name" required maxLength={48} pattern="[a-zA-Z0-9][a-zA-Z0-9 ._\(\)\-]*" title="Start with a letter or number. Use letters, numbers, spaces, dots, underscores, parentheses or hyphens." placeholder={mcp ? 'Support' : 'Order status'} /></Field>
        {!mcp && <Field label="Method">{(props) => <Select {...props} value={method}
          options={METHODS.map((value) => ({value, label: value}))} onValueChange={(value) => {
            const next = METHODS.find((m) => m === value);
            if (!next) return;
            setMethod(next);
            if (next !== 'GET') setRows(rows.map((row) => row.type === 'boolean' ? {...row, type: 'string'} : row));
          }} />}</Field>}
        <Field label="Endpoint URL" info={mcp ? 'Use public HTTPS without query parameters, credentials or fragments.' : 'Public HTTPS without a query. Name a whole path segment {number} to fill it from a parameter.'}>
          {props => <Input {...props} name="url" type="url" required maxLength={1000} placeholder={mcp ? 'https://example.org/mcp' : 'https://example.org/orders/{number}'} />}
        </Field>
        {mcp && <p className="text-xs text-muted">Leave authentication empty or supply a restricted bearer token or static headers. Discovery never calls a tool.</p>}
        {mcp && <Field label="Bearer token" optional hint="Use a shared credential. Never enter a personal token.">
          <Input name="token" type="password" maxLength={2048} autoComplete="new-password" />
        </Field>}
        {!mcp && <>
          <Field label="When to use this tool" optional info="If left blank, the assistant uses the connection name.">
            {(props) => <Input {...props} name="description" minLength={3} maxLength={400} placeholder="Look up an order by its number" />}
          </Field>
          <SetupSection title="Parameters" count={rows.length}>
            {rows.map(({id, type, place}, index) => (
              <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t border-border pt-3 first:border-0 first:pt-0 @sm:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)_auto]">
                <Field className={method === 'DELETE' ? 'min-w-0 @sm:col-span-2' : 'min-w-0'} label="Name"><Input name={'key' + id} required placeholder="number" /></Field>
                <div className="col-span-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-2 @sm:contents">
                  <Field className="flex min-w-0 flex-col space-y-0 gap-2" label="Type">{(props) => <Select {...props} value={type}
                    options={PARAMETER_TYPES.filter((value) => method === 'GET' || value !== 'boolean').map((value) => ({value, label: value}))} onValueChange={(value) => {
                      const next = PARAMETER_TYPES.find((t) => t === value);
                      if (next) setRows(rows.map((row) => row.id === id ? {...row, type: next} : row));
                    }} />}</Field>
                  {sendsBody(method) && <Field className="flex min-w-0 flex-col space-y-0 gap-2" label="Sent in">{(props) => <Select {...props} value={place}
                    options={[{value: 'body', label: 'Body'}, {value: 'query', label: 'Query'}]}
                    onValueChange={(value) => setRows(rows.map((row) => row.id === id ? {...row, place: value === 'query' ? 'query' : 'body'} : row))} />}</Field>}
                  {method === 'GET' && <Field className="min-w-0" label="Test value"><Input name={'sample' + id} required maxLength={500} /></Field>}
                </div>
                <Button type="button" variant="ghost" size="icon" className="col-start-2 row-start-1 @sm:col-start-4" aria-label={'Remove parameter ' + (index + 1)} onClick={() => setRows(rows.filter((r) => r.id !== id))}><X /></Button>
              </div>
            ))}
            {rows.length > 0 && <p className="text-xs text-muted">A parameter named in the URL goes in the path.</p>}
            <Button type="button" variant="outline" size="sm" disabled={rows.length >= 12} onClick={() => setRows([...rows, {id: (rows.at(-1)?.id ?? 0) + 1, type: 'string', place: sendsBody(method) ? 'body' : 'query'}])}>
              <Plus aria-hidden />Add parameter
            </Button>
          </SetupSection>
        </>}
          <SetupSection title="Secret headers" count={headers.length}>
            <p className="text-xs text-muted">Shared keys only, never a personal one. For a bearer token, add <span className="font-mono">Authorization</span> with the value <span className="font-mono">Bearer your-token</span>.</p>
            {headers.map((id, index) => (
              <div key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t border-border pt-3 @sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                <Field className="min-w-0" label="Header name"><Input name={'header' + id} required maxLength={40} pattern="[A-Za-z][A-Za-z0-9\-]*" placeholder="X-Api-Key" /></Field>
                <Field className="col-span-2 min-w-0 @sm:col-span-1" label="Secret value"><Input name={'secret' + id} type="password" required maxLength={2048} autoComplete="new-password" /></Field>
                <Button type="button" variant="ghost" size="icon" className="col-start-2 row-start-1 @sm:col-start-3" aria-label={'Remove header ' + (index + 1)} onClick={() => setHeaders(headers.filter((other) => other !== id))}><X /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" disabled={headers.length >= 5} onClick={() => setHeaders([...headers, (headers.at(-1) ?? 0) + 1])}>
              <Plus aria-hidden />Add header
            </Button>
          </SetupSection>
        {!mcp && <ResponseFields onEdit={() => setError('')} />}
        {preview && <div className="space-y-2 text-sm" role="status">
          <p>{preview.sources.length} operations discovered. Review before saving.</p>
          {preview.sources.map(source => <p key={source.name} className="break-all">{source.name} · {source.effect} · {source.reason}</p>)}
          <Button type="submit" variant="outline">Save connection</Button>
        </div>}
        <label className="flex items-start gap-2 text-xs">
          <Checkbox name="shared" required className="mt-0.5" />
          I verified that the upstream account is restricted to the intended operations and data.
        </label>
        {!mcp && method !== 'GET' && <Alert tone="warning">This operation changes data. It is not sent while connecting, and stays off until you switch it on.</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
        {busy && <p role="status" className="text-xs">{mcp || method === 'GET' ? 'Testing the connection…' : 'Saving the connection…'}</p>}
      </fieldset>
    </form>
  );
}

function SetupSection({title, count, children}: {title: string; count: number; children: ReactNode}) {
  return (
    <details className="group rounded-lg border border-border">
      <summary className="focus-ring flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        {title}
        <span className="text-xs text-muted tabular-nums">{count}</span>
        <ChevronDown aria-hidden className="ml-auto size-4 text-muted group-open:rotate-180" />
      </summary>
      <div className="@container space-y-3 px-3 pb-3">{children}</div>
    </details>
  );
}
