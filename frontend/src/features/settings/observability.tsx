import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {disconnectLangfuse, getLangfuse, saveLangfuse, testLangfuse, type LangfuseConnection} from '@/lib/api/observability';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {Segmented} from '@/ui/segmented';
import {Select} from '@/ui/select';
import {Skeleton} from '@/ui/skeleton';
import {Switch} from '@/ui/switch';
import {toast} from '@/ui/toast';
import {REGIONS, isEdited, keysChanged, keysOf, savedValues, statusOf, validate, type ObservabilityValues} from './observability-form';
import {SettingsRow} from './settings-row';

const REFRESH = 15_000;

/** Where an organization's answers are traced. Stays mounted while another settings tab is open, so edits survive. */
export function Observability({active}: {active: boolean}) {
  const orgId = useOrgId();
  const {data, error, loading, reload} = useResource(`observability:${orgId}`, async (signal) => ({connection: await getLangfuse(orgId, signal)}),
    (found) => (active && found?.connection?.enabled ? REFRESH : null));
  // What this page just saved or removed, until the next load replaces the one it was saved over.
  const [latest, setLatest] = useState<{connection: LangfuseConnection | null; over: typeof data} | null>(null);
  const saved = latest && latest.over === data ? latest.connection : data?.connection;

  if (loading) return active ? <Skeleton role="status" aria-label="Loading observability" className="h-56 rounded-lg" /> : null;
  if (saved === undefined) {
    return (
      <Alert tone="danger" title="Could not load observability" action={<Button variant="outline" size="sm" onClick={reload}>Try again</Button>}>
        {error}
      </Alert>
    );
  }
  return <ObservabilityForm orgId={orgId} saved={saved} onSaved={(connection) => {
    setLatest({connection, over: data});
    reload();
  }} />;
}

export function ObservabilityForm({orgId, saved, onSaved}: {
  orgId: string;
  saved: LangfuseConnection | null;
  onSaved: (connection: LangfuseConnection | null) => void;
}) {
  const [edits, setEdits] = useState<Partial<ObservabilityValues>>({});
  const [pending, setPending] = useState<'save' | 'test' | 'disconnect' | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [problem, setProblem] = useState<{title: string; message: string} | null>(null);
  const [tested, setTested] = useState('');
  const [confirming, setConfirming] = useState(false);

  const values = {...savedValues(saved), ...edits};
  const edited = isEdited(saved, values);
  const errors = submitted ? validate(saved, values) : {};
  const status = saved && statusOf(saved);

  const change = (patch: Partial<ObservabilityValues>) => {
    setEdits((current) => ({...current, ...patch}));
    setProblem(null);
    setTested('');
  };

  /** Shows what is missing. Returns whether the form can be sent. */
  const ready = (form: HTMLFormElement | null) => {
    setSubmitted(true);
    if (!Object.keys(validate(saved, values)).length) return true;
    requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    return false;
  };

  const run = async (action: 'save' | 'test' | 'disconnect', title: string, work: () => Promise<void>) => {
    setPending(action);
    setProblem(null);
    setTested('');
    try {
      await work();
    } catch (error) {
      setProblem({title, message: errorMessage(error)});
    } finally {
      setPending(null);
    }
  };

  const finish = (connection: LangfuseConnection | null, message: string) => {
    onSaved(connection);
    setEdits({});
    setSubmitted(false);
    toast.success(message);
  };

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !edited || !ready(event.currentTarget)) return;
    void run('save', 'Observability was not saved', async () => {
      const connection = await saveLangfuse(orgId, {...keysOf(values), enabled: values.enabled, includeContent: values.includeContent});
      finish(connection, saved ? 'Observability saved.' : `Connected to ${connection.projectName}.`);
    });
  };

  const test = (form: HTMLFormElement | null) => {
    if (pending || !ready(form)) return;
    void run('test', 'Connection test failed', async () => setTested(await testLangfuse(orgId, keysOf(values))));
  };

  const disconnect = () => void run('disconnect', 'Langfuse is still connected', async () => {
    await disconnectLangfuse(orgId);
    setConfirming(false);
    finish(null, 'Langfuse disconnected.');
  });

  return (
    <form onSubmit={save} noValidate>
      <Card>
        <CardHeader title="Langfuse" info="Follow each answer through its model and tool calls in your own Langfuse project. An answer never waits for Langfuse and never fails because of it."
          description={saved ? (
            <>Project {saved.projectName}. {saved.lastSentAt ? `Last trace sent ${formatDateTime(saved.lastSentAt)}.` : 'No trace sent yet.'}</>
          ) : 'Send a trace of every assistant answer to Langfuse.'}
          actions={status && <Badge dot tone={status.tone}>{status.label}</Badge>} />
        {saved?.enabled && saved.lastError ? (
          <div className="border-b border-border p-(--pad)">
            <Alert tone="warning" title="The latest trace was not accepted">
              {saved.lastError}{saved.lastErrorAt ? ` ${formatDateTime(saved.lastErrorAt)}.` : ''}
            </Alert>
          </div>
        ) : null}
        <fieldset disabled={pending !== null} className="min-w-0 divide-y divide-border">
          <SettingsRow label="Hosting">
            {() => (
              <Segmented aria-label="Hosting" value={values.hosting} onValueChange={(hosting) => change({hosting})}
                options={[{value: 'cloud', label: 'Langfuse Cloud'}, {value: 'self', label: 'Self-hosted'}]} />
            )}
          </SettingsRow>
          {values.hosting === 'cloud' ? (
            <SettingsRow label="Region" hint="The region your Langfuse project is in.">
              {(props) => <Select {...props} value={values.region} options={REGIONS} onValueChange={(region) => change({region})} />}
            </SettingsRow>
          ) : (
            <SettingsRow label="Base URL" error={errors.address}
              hint="The address you open Langfuse with. Whoever runs this installation must first allow a private address.">
              {(props) => <Input {...props} type="url" autoComplete="off" maxLength={300} placeholder="https://langfuse.example.com"
                value={values.address} onChange={(event) => change({address: event.target.value})} />}
            </SettingsRow>
          )}
          <SettingsRow label="Public key" hint="In Langfuse, open the project's settings, then API keys." error={errors.publicKey}>
            {(props) => <Input {...props} autoComplete="off" spellCheck={false} maxLength={200} placeholder="pk-lf-…" className="font-mono"
              value={values.publicKey} onChange={(event) => change({publicKey: event.target.value})} />}
          </SettingsRow>
          <SettingsRow label="Secret key" hint={saved ? 'Leave blank to keep the encrypted key.' : 'Stored encrypted for this organization.'} error={errors.secretKey}>
            {(props) => <PasswordInput {...props} autoComplete="new-password" maxLength={500} placeholder={saved ? 'Key saved' : 'sk-lf-…'}
              value={values.secretKey} onChange={(event) => change({secretKey: event.target.value})} />}
          </SettingsRow>
          <SettingsRow label="Send traces" hint="Steps, times, models, token counts, tool names, channel, version and outcome.">
            {(props) => <Switch {...props} checked={values.enabled} onClick={() => change({enabled: !values.enabled})} />}
          </SettingsRow>
          <SettingsRow label="Include message content" hint="When off, traces carry no message text.">
            {(props) => (
              <>
                <Switch {...props} aria-describedby={`${props['aria-describedby']} content-warning`} checked={values.includeContent}
                  onClick={() => change({includeContent: !values.includeContent})} />
                <Alert id="content-warning" role="note" tone="warning" title="Private text goes to Langfuse when this is on" className="mt-3">
                  Questions, replies, instructions, document passages, tool results such as CRM records, and email senders’ names and
                  addresses. These copies stay in Langfuse after AskBase’s history period ends or a conversation is deleted.
                </Alert>
              </>
            )}
          </SettingsRow>
        </fieldset>
        {problem && !confirming ? (
          <div className="border-t border-border p-(--pad)"><Alert tone="danger" title={problem.title}>{problem.message}</Alert></div>
        ) : null}
        {tested ? (
          <div className="border-t border-border p-(--pad)">
            <Alert tone="success" title="Connection works">These keys belong to the project {tested}.{edited ? ' Save to use them.' : ''}</Alert>
          </div>
        ) : null}
        <CardFooter className="flex-wrap">
          <p className="mr-auto text-xs text-muted max-sm:basis-full">
            {edited ? 'You have unsaved changes.' : saved ? `Last saved ${formatDateTime(saved.updatedAt)}.` : 'Not connected.'}
          </p>
          {saved ? <Button variant="ghost" disabled={pending !== null} onClick={() => { setProblem(null); setConfirming(true); }}>Disconnect</Button> : null}
          <Button variant="outline" loading={pending === 'test'} disabled={pending !== null}
            onClick={(event) => test(event.currentTarget.form)}>Test connection</Button>
          <Button type="submit" variant={edited ? 'primary' : 'outline'} loading={pending === 'save'} disabled={pending !== null || !edited}>
            {pending === 'save' && keysChanged(saved, values) ? 'Testing and saving…' : saved ? 'Save' : 'Connect'}
          </Button>
        </CardFooter>
      </Card>
      {confirming ? (
        <ConfirmSheet title="Disconnect Langfuse?" action="Disconnect" busy={pending === 'disconnect'} error={problem?.message}
          description="AskBase stops sending traces and removes the saved keys. Traces already in Langfuse stay there. Delete them in Langfuse if you need to."
          onClose={() => { setConfirming(false); setProblem(null); }} onConfirm={disconnect} />
      ) : null}
    </form>
  );
}
