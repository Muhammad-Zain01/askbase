import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {testConnector, type Connector, type TestResult} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';

const show = (value: unknown) => typeof value === 'string' ? value : JSON.stringify(value, null, 2);

function Block({title, value}: {title: string; value: unknown}) {
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{title}</p>
      <pre className="max-h-80 overflow-auto rounded-md bg-surface-alt p-3 font-mono text-xs">{show(value)}</pre>
    </div>
  );
}

/** `firstName` as "First name". */
const words = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase());

/** Calls the saved operation by hand, so a person can see the real reply before the assistant uses it. */
export function ConnectorTest({item}: {item: Connector}) {
  const org = useOrgId();
  // An app has several tools. Only the ones that read can be tried, so a test never adds a record.
  const app = item.kind !== 'api';
  const tools = app ? item.tools.filter(({method}) => method === 'GET') : item.tools;
  const [chosen, setChosen] = useState('');
  const tool = tools.find(({name}) => name === chosen) ?? tools[0];
  const properties = Object.entries((tool?.parameters as {properties?: Record<string, {type?: string; description?: string}>} | undefined)?.properties ?? {});
  const required = (tool?.parameters as {required?: string[]} | undefined)?.required;
  const isOptional = (name: string) => !!required && !required.includes(name);
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TestResult>();
  if (!tool) return null;
  const write = tool.method !== 'GET';

  async function send(form: FormData) {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const filled = properties.filter(([name, {type}]) => !isOptional(name) || (type === 'boolean' ? name in flags : !!String(form.get(name) ?? '').trim()));
      const args = Object.fromEntries(filled.map(([name, {type}]) => {
        const value = String(form.get(name) ?? '').trim();
        if (type === 'boolean') return [name, flags[name] !== 'false'];
        return [name, type === 'string' ? value : Number(value)];
      }));
      setResult(await testConnector(org, item.id, args, app ? tool?.name : undefined));
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <section aria-label="Test">
        <CardHeader title={app ? 'Test a tool' : 'Test this tool'}
          description={app ? `Reads from ${item.name} and shows what the assistant would get. Nothing is changed.` : 'Sends the saved request with your values and shows the reply.'} />
        <form className="space-y-4 p-(--pad) text-sm" onSubmit={(event) => { event.preventDefault(); void send(new FormData(event.currentTarget)); }}>
          {app && <Field label="Tool">{(props) => <Select {...props} disabled={busy} value={tool.name} options={tools.map(({name, label}) => ({value: name, label: label ?? name}))}
            onValueChange={(value) => { setChosen(value); setResult(undefined); setError(''); }} />}</Field>}
          {properties.map(([name, {type, description}]) => (
            <Field key={tool.name + name} label={app ? words(name) : name} hint={app ? description : undefined} optional={isOptional(name)}>
              {type === 'boolean'
                ? (props) => <Select {...props} value={flags[name] ?? 'true'} options={[{value: 'true', label: 'true'}, {value: 'false', label: 'false'}]} onValueChange={(value) => setFlags({...flags, [name]: value})} />
                : <Input name={name} required={!isOptional(name)} maxLength={500} type={type === 'string' ? 'text' : 'number'} step={type === 'integer' ? 1 : 'any'} />}
            </Field>
          ))}
          {write && <Alert tone="warning">This sends a real {tool.method} request. It changes data in the service.</Alert>}
          <Button type="submit" variant="outline" loading={busy}>{app ? 'Run test' : 'Send test request'}</Button>
          {error && <Alert tone="danger">{error}</Alert>}
        </form>
        {result && (
          <div className="space-y-3 border-t border-border p-(--pad)">
            {app ? <p className="sr-only" role="status">Test finished</p> : (
              <p className="flex items-center gap-2 text-sm font-medium" role="status">
                Status <Badge tone={result.status < 300 ? 'success' : 'danger'}>{result.status}</Badge>
              </p>
            )}
            {result.problem && <Alert tone="danger">{result.problem}</Alert>}
            {!app && <Block title="Sent" value={result.sent} />}
            {result.reply !== null && <Block title="Reply from the service" value={result.reply} />}
            {result.shared !== null && <Block title="What the assistant gets" value={result.shared} />}
          </div>
        )}
      </section>
    </Card>
  );
}
