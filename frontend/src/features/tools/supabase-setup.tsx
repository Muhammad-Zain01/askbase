import {useRef, useState} from 'react';
import {useNavigate} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {addConnector, probeSupabase, type ConnectorInput} from '@/lib/api/tools';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {Field, Input} from '@/ui/input';
import {connectorPath} from './tool-path';

export function SupabaseSetup({id, createAfterSave, busy, setBusy}: {
  id: string; createAfterSave: boolean; busy: boolean; setBusy: (busy: boolean) => void;
}) {
  const org = useOrgId();
  const form = useRef<HTMLFormElement>(null);
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [count, setCount] = useState<number>();
  const [starter, setStarter] = useState(false);

  async function submit(save: boolean) {
    const element = form.current;
    if (busy || !element?.reportValidity()) return;
    const data = new FormData(element);
    const read = (name: string) => String(data.get(name) ?? '').trim();
    const body: ConnectorInput = {kind: 'supabase', name: read('name'), url: read('url'),
      binding: read('binding'), token: read('token'), shared: data.has('shared')};
    setBusy(true);
    setError('');
    try {
      if (save) {
        const result = await addConnector(org, body);
        element.reset();
        if (form.current === element) void navigate(connectorPath(result.connector) + (createAfterSave ? '?create=1' : ''));
      } else {
        const result = await probeSupabase(org, body);
        if (form.current === element) setCount(result.count);
      }
    } catch (caught) {
      if (form.current === element) setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={form} id={id} key={org} onChange={() => setCount(undefined)}
      onSubmit={event => { event.preventDefault(); void submit(true); }}>
      <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <Button type="button" autoFocus variant={starter ? 'outline' : 'soft'} aria-pressed={!starter} onClick={() => setStarter(false)}>Use my existing database</Button>
          <Button type="button" autoFocus variant={starter ? 'soft' : 'outline'} aria-pressed={starter} onClick={() => setStarter(true)}>Start from a template</Button>
        </div>
        <section className="space-y-2 rounded-lg border border-border bg-surface-alt p-4 text-xs text-muted">
          <h4 className="font-medium text-fg">One-time setup by your Supabase administrator</h4>
          <ol className="list-decimal space-y-2 pl-4">
            <li>In your Supabase project, review <code>integrations/supabase</code> and run <code>install.sql</code> once to set up restricted access.</li>
            {starter ? <li>Choose a template and run its SQL file to create new objects in <code>askbase</code>. No sample records are added.
              <ul className="mt-1 list-disc space-y-1 pl-4">
                <li><code>leads.sql</code> collects contact details and a topic.</li>
                <li><code>complaints.sql</code> records issues and tracks their status.</li>
                <li><code>appointments.sql</code> shows available slots and reserves them.</li>
              </ul>
            </li> : <li>Keep existing tables in place. Expose only the approved fields and actions through views or functions in the <code>askbase</code> schema.</li>}
            <li>Deploy the <code>askbase-v1</code> Edge Function, approve its operations and bind it to this organization
              <code className="mt-1 block break-all text-fg">{org}</code>
            </li>
          </ol>
        </section>
        <div className="space-y-1">
          <h4 className="font-medium">Finish in AskBase as an owner or admin</h4>
          <p className="text-xs text-muted">Ask the project administrator for the URL, integration identifier and dedicated secret. Connecting checks access. It won’t run SQL scripts or import your records.</p>
        </div>
        <Field label="Connection name"><Input name="name" required maxLength={48} /></Field>
        <Field label="Project URL"><Input name="url" type="url" placeholder="https://your-project.supabase.co" required /></Field>
        <Field label="Integration identifier"><Input name="binding" required maxLength={64} /></Field>
        <Field label="Integration secret" hint="Use only the dedicated gateway secret. Never enter a project key or database password.">
          <Input type="password" name="token" required autoComplete="new-password" maxLength={68} />
        </Field>
        <label className="flex gap-2"><Checkbox name="shared" required />I trust this shared service for the organization.</label>
        <Button type="button" variant="outline" onClick={() => void submit(false)}>Test connection</Button>
        {count !== undefined && <Alert tone="success" title="Connection test passed">
          {count || 'No'} authorized {count === 1 ? 'operation' : 'operations'} found. {count ? 'Choose Test and save to keep this connection.' : 'Ask your administrator to check grants and approved objects.'}
        </Alert>}
        {error && <Alert tone="danger">{error}</Alert>}
      </fieldset>
    </form>
  );
}
