import {useRef, useState, type ReactNode} from 'react';
import {useSearchParams} from 'react-router';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {listVersions} from '@/lib/api/versions';
import {listChannels} from '@/lib/api/channels';
import {actions, deleteSpec, discover, loadSpec, restrict, saveSpec, testSpec, type Spec, type Target} from '@/lib/api/supabase';
import {approveChangedTool, refreshConnector, switchTool, type Connector} from '@/lib/api/tools';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {Checkbox} from '@/ui/checkbox';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Sheet, SheetClose, SheetContent} from '@/ui/sheet';
import {checkMapping, formatHint, typed} from './supabase-validation';
import {SupabaseResult, type TestResult} from './supabase-result';

type Props = {item: Connector; reload: () => void};
const labels = {select: 'Select', count: 'Count', insert: 'Insert', update: 'Update', rpc: 'Run function'};

export function SupabaseBuilder({item, reload}: Props) {
  const org = useOrgId();
  const impact = useResource(item.tools.length ? org + item.id + item.revision : null, signal =>
    Promise.all([listVersions(org, signal), listChannels(org, signal)]));
  const launcher = useRef<HTMLElement | null>(null);
  function open(name: string) {
    launcher.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setName(name);
  }
  const [params, setParams] = useSearchParams();
  const [localName, setName] = useState<string | null>(null);
  const requested = params.get('tool');
  const name = requested ?? (params.has('create') && !item.suspended ? '' : localName);
  const controls = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function close() {
    setName(null);
    requestAnimationFrame(() => (launcher.current ?? controls.current?.querySelector('button:enabled'))?.focus());
    if (requested !== null || params.has('create')) setParams({}, {replace: true});
    reload();
  }
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
      reload();
    } catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  function publishedImpact(t: Connector['tools'][number]) {
    const versions = impact.data?.[0].filter(v => v.tools.operations.some(op =>
      op.connectorId === item.id && op.name === t.name && op.review === t.review));
    if (!versions?.length) return null;
    const affected = impact.data?.[1].filter(c => t.channels?.includes(c.id) && versions.some(v => v.number === c.version));
    return <p className="break-words text-xs">
      Editing, suspending or removing affects {versions.map(v => v.name).join(', ')}.
      {affected?.map(c => <span key={c.id} className="block">{c.name} · {c.versionPin ? 'Pinned' : 'Follows latest'} · Version {c.version}{!c.enabled && ' · Off'}</span>)}
    </p>;
  }
  const selected = item.tools.find(t => t.name === name);
  return <Card>
    <CardHeader title="Supabase tools" description="Review each tool before enabling it. Draft changes do not change a published selection." />
    <div className="space-y-4 p-(--pad) text-sm">
      {item.suspended && <Alert tone="warning">This connection is suspended in Draft and all published versions.</Alert>}
      {item.offline && <Alert tone="warning">Last refresh failed. Check the gateway and refresh before making changes.</Alert>}
      <div ref={controls} className="flex flex-wrap gap-2">
        <Button disabled={busy || item.suspended} onClick={() => open('')}>Create tool</Button>
        <Button disabled={busy || item.suspended} variant="outline" onClick={() => void run(() => refreshConnector(org, item.id))}>Refresh objects</Button>
        <Button disabled={busy} variant="outline" onClick={() => void run(() => restrict(org, item.id, item.revision, !item.suspended))}>
          {item.suspended ? 'Resume connection' : 'Suspend everywhere'}
        </Button>
      </div>
      {impact.loading && <p role="status">Checking published versions…</p>}
      {impact.error && <Alert tone="warning">Could not check which published channels would be affected.</Alert>}
      {item.tools.map(t => {
        return <div key={t.name} className="space-y-2 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-2"><strong className="break-all">{t.label}</strong><Badge>{t.action}</Badge>
          <Badge tone={t.stale || t.held || item.suspended ? 'warning' : t.enabled ? 'success' : 'neutral'}>{t.held || item.suspended ? 'Suspended' : t.stale ? 'Schema changed' : t.enabled ? 'On in Draft' : 'Off in Draft'}</Badge>
        </div>
        <p className="break-words text-xs text-muted">{t.description}</p>
        {publishedImpact(t)}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="h-auto max-w-full whitespace-normal break-all py-1.5" variant="outline" disabled={busy} onClick={() => open(t.name)}>Review or edit {t.label}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void run(() => restrict(org, item.id, item.revision, !t.held, t.name))}>
            {t.held ? 'Resume tool' : 'Suspend tool everywhere'}
          </Button>
          {!t.stale && !t.changed && !item.suspended && !t.held && <Button size="sm" variant="outline" disabled={busy}
            onClick={() => void run(() => switchTool(org, t.name, !t.enabled, item))}>{t.enabled ? 'Turn off' : 'Turn on'} in Draft</Button>}
        </div>
      </div>;
      })}
      {error && <Alert tone="danger">{error}</Alert>}
    </div>
    <Sheet open={name !== null} onOpenChange={visible => { if (!visible && !busy) close(); }}>
      <Editor impact={selected && (impact.error ? <Alert tone="warning">Could not check published versions.</Alert> : publishedImpact(selected))}
        key={org + item.id + name} visible={name !== null} item={item} name={name ?? ''} reload={close} busy={busy} setBusy={setBusy} />
    </Sheet>
  </Card>;
}

function Editor({item, name, reload, busy, setBusy, visible, impact}: Props & {impact: ReactNode; visible: boolean; name: string; busy: boolean; setBusy: (value: boolean) => void}) {
  const org = useOrgId();
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({search: '', offset: 0, revision: ''});
  const [selected, choose] = useState<Target>();
  const [changing, setChanging] = useState(!name);
  const [remove, setRemove] = useState(false);
  const tool = item.tools.find(t => t.name === name);
  const page = useResource(visible ? JSON.stringify([org, item.id, query]) : null, signal =>
    discover(org, item.id, new URLSearchParams({...query, offset: String(query.offset), force: 'true'}), signal));
  const saved = useResource(name ? org + item.id + name : null, signal => loadSpec(org, item.id, name, signal));
  const data = page.data;
  const target = selected ?? (!changing ? saved.data?.target : undefined);
  const fresh = data && !data.offline && !page.error && !page.refreshing;
  const [edited, setEdited] = useState(false);

  async function run(task: () => Promise<unknown>, close = true) {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await task(); if (close) reload(); }
    catch (err) { setError(errorMessage(err)); }
    finally { setBusy(false); }
  }
  return <SheetContent title={name ? 'Review ' + (tool?.label ?? 'Supabase tool') : 'Create Supabase tool'} description={item.name + ' · askbase'}
      closeDisabled={busy} footer={<div className="flex flex-wrap justify-end gap-2">
        <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
        {remove ? <Button variant="destructive" loading={busy}
          onClick={() => void run(() => deleteSpec(org, item.id, name, item.revision))}>Remove tool</Button> : target && <>
          <Button type="submit" form="database-tool" disabled={!fresh} loading={busy} variant="outline">Save as disabled</Button>
          {tool?.changed && !tool.stale && !changing && !edited && <Button disabled={!fresh || busy}
            onClick={() => void run(() => approveChangedTool(org, item, name))}>Approve and enable</Button>}
        </>}
      </div>}>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          {name && <Button size="sm" disabled={busy} variant="ghost" onClick={() => setRemove(!remove)}>{remove ? 'Keep tool' : 'Remove'}</Button>}
          {target && <Button size="sm" disabled={busy} variant="outline" onClick={() => {setChanging(true); choose(undefined);}}>Change target</Button>}
          <Button size="sm" disabled={busy || page.loading} variant="outline" onClick={page.reload}>Refresh</Button>
        </div>
        {impact}
        {(tool?.held || item.suspended) && <Alert tone="warning">Suspended in Draft and all published versions.</Alert>}
        {tool?.stale && !changing && <Alert tone="warning">This target changed. Choose Change target and map the approved fields again before saving.</Alert>}
        {remove && <Alert tone="warning">Removing this tool stops it in Draft and all versions, including pinned channels. Your database stays unchanged.</Alert>}
        {(page.loading || saved.loading) && <p role="status">Checking approved objects…</p>}
        {data?.offline && <Alert tone="warning">Offline. Showing objects last checked {new Date(data.checked * 1000).toLocaleString()}. Refresh before saving.</Alert>}
        {(page.error || saved.error) && <Alert tone="danger">{page.error || saved.error}</Alert>}
        {!remove && !target && data && changing && <>
          <form className="flex gap-2" onSubmit={e => {e.preventDefault(); setQuery({search, offset: 0, revision: ''});}}>
            <Input aria-label="Search objects" placeholder="Search objects" value={search} onChange={e => setSearch(e.target.value)} />
            <Button variant="outline" type="submit">Search</Button>
          </form>
          {actions.map(action => {
            const choices = data.objects.filter(o => o.action === action);
            return choices.length > 0 && <div className="space-y-2" key={action}>
              <h4 className="font-medium">{labels[action]}</h4>
              {choices.map(o => <Button key={o.id} variant="outline" className="h-auto w-full flex-wrap justify-start break-all py-2"
                onClick={() => choose(o)}>{o.name} · {o.kind} {data.new.includes(o.id) && <Badge>New</Badge>}</Button>)}
            </div>;
          })}
          {!data.objects.length && <p>Check schema usage, grants, supported types and the gateway allowlist.</p>}
          <p>{query.offset + data.objects.length} of {data.total} operations</p>
          {query.offset > 0 && <Button variant="outline" onClick={() => setQuery({...query, offset: 0, revision: ''})}>First page</Button>}
          {query.offset + data.objects.length < data.total && <Button variant="outline" onClick={() => setQuery({...query,
            offset: query.offset + data.objects.length, revision: data.revision})}>Next page</Button>}
        </>}
        {target && !remove && <MappingForm item={item} name={name} target={target} initial={changing ? undefined : saved.data}
          busy={busy || !fresh} run={run} edit={() => {setEdited(true); setError('');}} />}
        {error && <div tabIndex={-1} ref={node => { node?.focus(); }}><Alert tone="danger">{error}</Alert></div>}
      </div>
    </SheetContent>;
}

function MappingForm({target, item, name, initial, busy, run, edit}: {
  target: Target; item: Connector; name: string; initial?: Spec; busy: boolean; edit: () => void;
  run: (task: () => Promise<unknown>, close?: boolean) => Promise<void>;
}) {
  const org = useOrgId();
  const {action, columns} = target;
  const write = action !== 'select' && action !== 'count';
  const channels = useResource(target.public ? org : null, signal => listChannels(org, signal));
  const [preview, setPreview] = useState<TestResult>();
  const form = useRef<HTMLFormElement>(null);
  const [attempt, setAttempt] = useState<'test' | 'save'>();
  const [spec, setSpec] = useState<Spec>(initial ?? {label: '', guidance: '', target, fields: [], order: null,
    limit: 5, mappings: [], members: false, channels: [], public_review: false});
  const [samples, setSamples] = useState<Record<string, string>>({});
  function change(values: Partial<Spec>) {
    edit();
    setPreview(undefined);
    setSpec({...spec, public_review: false, ...values});
  }
  const toggle = (list: string[], key: string) => list.includes(key) ? list.filter(k => k !== key) : [...list, key];
  const removed = channels.data && spec.channels.filter(id => !channels.data?.some(c => c.id === id));
  const check = checkMapping(spec, attempt === 'test' ? samples : undefined);
  const errors = attempt ? check.errors : {};
  function submit(mode: 'test' | 'save') {
    if (busy) return;
    setPreview(undefined);
    setAttempt(mode);
    const {errors, sample} = checkMapping(spec, mode === 'test' ? samples : undefined);
    if (Object.keys(errors).length) {
      requestAnimationFrame(() => {
        const first = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        first?.focus({preventScroll: true});
        first?.scrollIntoView({block: 'center'});
      });
      return;
    }
    if (!form.current?.reportValidity()) return;
    if (mode === 'save') void run(() => saveSpec(org, item.id, name, item.revision, spec));
    else void run(async () => {
      setPreview(await testSpec(org, item.id, item.revision, spec, sample));
    }, false);
  }
  return <form id="database-tool" ref={form} noValidate onSubmit={e => {e.preventDefault(); submit('save');}}>
    <fieldset disabled={busy} className="min-w-0 space-y-4 break-words">
      <p className="break-all font-medium">{labels[action]} · askbase.{target.name}</p>
      <p className="text-xs text-muted">Choose only data safe for everyone who can read the chat. Returned fields can reach the model provider, history and citations. Never enter secrets in fixed values.</p>
      {write && <Alert tone="warning">A person must confirm each change. A preview cannot test database constraints.</Alert>}
      <Field label="Tool name" error={errors.label}>{props => <Input {...props} required maxLength={48} value={spec.label} onChange={e => change({label: e.target.value})} />}</Field>
      <Field label="When to use this tool" optional><Input placeholder={labels[action] + ' for ' + (spec.label || 'this task')} maxLength={400} value={spec.guidance} onChange={e => change({guidance: e.target.value})} /></Field>
      {action === 'select' && <p tabIndex={-1} aria-invalid={!!errors.fields}
        className={errors.fields ? 'text-xs text-danger' : 'text-xs text-muted'}>
        {errors.fields ?? 'Choose at least one field to return. Public chat also requires a filter.'}
      </p>}
      {check.errors.filter && <p tabIndex={-1} aria-invalid={!!errors.filter}
        className={errors.filter ? 'text-xs text-danger' : 'text-xs text-muted'}>{check.errors.filter}</p>}
      {errors.values && !columns.some(c => errors['source:' + c.name] || errors['sample:' + c.name]) && <p tabIndex={-1} aria-invalid className="text-xs text-danger">{errors.values}</p>}
      {columns.map(c => {
        const m = spec.mappings.find(v => v.name === c.name);
        const source = 'source:' + c.name;
        const parameter = m?.parameter ?? '';
        const sampleKey = 'sample:' + c.name;
        const modes = [!c.required && {value: 'skip', label: c.default ? 'Database default' : 'Omit'},
          ...(c.input || c.filter ? [!(write && c.type === 'boolean') && {value: 'ask', label: 'Ask the user'}, {value: 'fixed', label: 'Fixed value'}] : [])].filter(v => !!v);
        function map(next?: Spec['mappings'][number]) {
          if (m?.parameter && m.parameter !== next?.parameter) {
            setSamples(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => key !== m.parameter)));
          }
          change({mappings: [...spec.mappings.filter(v => v.name !== c.name), ...(next ? [next] : [])]});
        }
        return <div key={c.name} className="space-y-2 border-t border-border pt-3">
          <p className="break-all font-medium">{c.name} · {c.type}{c.unique && ' · Unique'}{c.required && ' · Required'}</p>
          {c.output && action !== 'count' && <label className="flex items-center gap-2"><Checkbox checked={spec.fields.includes(c.name)}
            onCheckedChange={() => change({fields: toggle(spec.fields, c.name), order: spec.order === c.name ? null : spec.order})} />Return {c.name}</label>}
          {(c.input || c.filter) && <Field label={(c.input ? 'Set ' : 'Filter ') + c.name} error={errors[source]}
            hint={c.required && !m ? 'Choose a fixed value or ask the user to supply this field.' : undefined}>{props => <Select {...props}
            value={m ? m.parameter !== null ? 'ask' : 'fixed' : c.required ? '' : 'skip'} placeholder="Choose a source" options={modes}
            onValueChange={value => map(value === 'skip' ? undefined : {name: c.name, op: c.input ? 'value' : 'eq',
              parameter: value === 'ask' ? c.name : null, fixed: value === 'fixed' ? '' : null, required: true})} />}</Field>}
          {m && m.op !== 'value' && <Field label="Comparison">{props => <Select {...props} value={m.op}
            options={['eq', ...(['date','timestamp','number','integer','decimal'].includes(c.type) ? ['gt','gte','lt','lte'] : [])]
              .map((value,i) => ({value, label: ['Equals','Greater than','At least','Less than','At most'][i]!}))}
            onValueChange={op => map({...m, op})} />}</Field>}
          {m && (m.parameter !== null ? <>
            <Field label="Parameter name" error={errors['parameter:' + c.name]}>{props => <Input {...props} value={parameter} required maxLength={40}
              onChange={e => map({...m, parameter: e.target.value})} />}</Field>
            {!c.required && <label className="flex items-center gap-2"><Checkbox checked={m.required}
              onCheckedChange={v => map({...m, required: !!v})} />Required input</label>}
            <Field label={'Test value for ' + c.name} optional={!m.required} error={errors[sampleKey]}
              hint={[m.required ? (write ? 'Required for preview only.' : 'Required for testing only.') : 'Leave blank to omit this input.', formatHint(c)].join(' ')}>
              {props => <Input {...props} maxLength={500} autoComplete="off"
                value={Object.hasOwn(samples, parameter) ? samples[parameter] : ''}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); submit('test'); } }}
                onChange={e => { setSamples({...samples, [parameter]: e.target.value}); setPreview(undefined); }} />}
            </Field>
          </> : <Field label={'Fixed ' + c.name} error={errors['fixed:' + c.name]} hint={formatHint(c) || 'Use a nonsecret value.'}>
            {props => <Input {...props} maxLength={500} defaultValue={String(m.fixed)}
              onChange={e => map({...m, fixed: typed(e.target.value, c.type)})} />}
          </Field>)}
        </div>;
      })}
      {action === 'select' && <>
        <Field label="Maximum rows"><Input type="number" min={1} max={20} required value={spec.limit} onChange={e => change({limit: Number(e.target.value)})} /></Field>
        <Field label="Sort by">{props => <Select {...props} value={spec.order ?? '-'} options={[{value: '-', label: 'Selected fields'}, ...spec.fields.map(value => ({value, label: value}))]}
          onValueChange={v => change({order: v === '-' ? null : v})} />}</Field>
      </>}
      <h4 className="border-t border-border pt-3 font-medium">Administrators only unless selected below</h4>
      {action !== 'update' && <label className="flex gap-2"><Checkbox checked={spec.members} onCheckedChange={v => change({members: !!v})} />Workspace members</label>}
      {removed && removed.length > 0 && <Alert tone="warning">
        This review includes deleted channels. Remove them before saving.
        <Button type="button" size="sm" variant="outline" onClick={() => change({channels: spec.channels.filter(id => !removed.includes(id))})}>
          Remove deleted channels
        </Button>
      </Alert>}
      {channels.error && <Alert tone="danger">{channels.error}</Alert>}
      {channels.data?.filter(c => c.kind === 'web' || c.kind === 'widget').map(c => <label key={c.id} className="flex gap-2">
        <Checkbox checked={spec.channels.includes(c.id)} onCheckedChange={() => change({channels: toggle(spec.channels, c.id)})} />
        {c.kind === 'widget' ? 'Widget' : 'Web chat'} · {c.name} · {c.versionPin ? 'Pinned' : 'Follows latest'}
      </label>)}
      <p className="break-words bg-surface-alt p-3 text-xs">{labels[action]} {target.name}. {spec.mappings.map(m =>
        m.name + ' ' + (m.op === 'value' ? '←' : m.op) + ' ' + (m.parameter ? 'user input ' + m.parameter : String(m.fixed))).join(' · ')}.
        Returns {action === 'count' ? 'count' : spec.fields.join(', ') || 'receipt only'}.</p>
      {spec.channels.length > 0 && check.errors.filter && <p className="text-xs text-muted">Set a required filter above before sharing this read.</p>}
      {spec.channels.length > 0 && <label className="flex gap-2"><Checkbox required aria-invalid={!!errors.review}
        aria-describedby={errors.review ? 'review-error' : undefined} checked={spec.public_review} onCheckedChange={v => change({public_review: !!v})} />I reviewed all inputs and outputs for anonymous use.</label>}
      {errors.review && <p id="review-error" className="text-xs text-danger">{errors.review}</p>}
      <Button type="button" variant="outline" onClick={() => submit('test')}>{write ? 'Preview changes' : 'Test read'}</Button>
      {preview && <SupabaseResult target={target} result={preview} />}
    </fieldset>
  </form>;
}
