import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {createWorkspaceKey, errorMessage, KEY_DAYS, MAX_KEY_NAME, type CreatedApiKey, type KeyDays, type KeyPermission} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {ConnectSteps} from './connect-agent';
import {CreatedKey} from './key-dialogs';
import {PERMISSION_GROUPS, PERMISSION_LABELS, PERMISSION_ORDER, READ_ONLY, STARTING_POINTS, startingPoint, type StartingPoint} from './permissions';

/** Creates an MCP key and then shows it, once, with the steps to connect with it. */
export function NewAgentKey({onCreated, onClose}: {onCreated: () => void; onClose: () => void}) {
  const orgId = useOrgId();
  const [name, setName] = useState('');
  const [permissions, setPermissions] = useState<KeyPermission[]>(READ_ONLY);
  const [days, setDays] = useState<KeyDays>(90);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(await createWorkspaceKey(orgId, {name: name.trim(), permissions, days}));
      onCreated();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (created) return <CreatedKey created={created} onClose={onClose}><ConnectSteps secret={created.key} /></CreatedKey>;
  return (
    <FormSheet
      title="New MCP key"
      description="An agent with this key works in this organization without signing in."
      action="Create key"
      busy={busy}
      disabled={!name.trim() || permissions.length === 0}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
    >
      <Field label="Name">{(props) => <Input {...props} autoFocus required maxLength={MAX_KEY_NAME} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder="Claude Code" />}</Field>
      <PermissionList value={permissions} disabled={busy} onChange={setPermissions} />
      <Field label="Expires" hint={days ? undefined : 'It works until you revoke it.'}>
        {(props) => (
          <Select {...props} value={String(days)} disabled={busy} onValueChange={(value) => setDays(KEY_DAYS.find((count) => String(count) === value) ?? null)}
            options={KEY_DAYS.map((count) => ({value: String(count), label: count ? `In ${count} days` : 'Never'}))} />
        )}
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
    </FormSheet>
  );
}

export function PermissionList({value, disabled, onChange}: {value: KeyPermission[]; disabled?: boolean; onChange: (value: KeyPermission[]) => void}) {
  const start = startingPoint(value);
  const points = Object.entries(STARTING_POINTS).map(([name, point]) => ({value: name, label: point.label}));
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <legend className="mb-2 text-xs font-medium">Permissions</legend>
      <Select aria-label="Start from" value={start ?? 'custom'} disabled={disabled} options={start ? points : [...points, {value: 'custom', label: 'Custom'}]}
        onValueChange={(name) => { if (name !== 'custom') onChange(STARTING_POINTS[name as StartingPoint].permissions); }} />
      {PERMISSION_GROUPS.map(({title, names}) => {
        const all = names.every((name) => value.includes(name));
        const set = (changed: KeyPermission[], on: boolean) => onChange(PERMISSION_ORDER.filter((name) => changed.includes(name) ? on : value.includes(name)));
        return (
          <div key={title} role="group" aria-label={title}>
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{title}</p>
              <Button variant="ghost" size="xs" disabled={disabled} onClick={() => set(names, !all)}>{all ? 'Clear all' : 'Select all'}</Button>
            </div>
            <div className="divide-y divide-border rounded-xl bg-background px-3.5">
              {names.map((name) => (
                <label key={name} className="flex min-h-10 cursor-pointer items-center gap-3 py-2">
                  <Checkbox checked={value.includes(name)} disabled={disabled} onCheckedChange={(checked) => set([name], checked === true)} />
                  <span className="min-w-0 flex-1 text-sm font-medium">{PERMISSION_LABELS[name].label}</span>
                  <span className="text-right text-xs text-muted">{PERMISSION_LABELS[name].detail}</span>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </fieldset>
  );
}
