import {useState, type FormEvent} from 'react';
import {Bot, Server} from 'lucide-react';
import {useOrganizations, useOrgId} from '@/features/organizations/organization-context';
import {createWorkspaceKey, errorMessage, KEY_DAYS, MAX_KEY_NAME, type CreatedAgentKey, type KeyDays, type KeyPermission} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Checkbox} from '@/ui/checkbox';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {PasswordInput} from '@/ui/password-input';
import {Select} from '@/ui/select';
import {SheetChoice} from '@/ui/sheet-choice';
import {Sheet, SheetContent} from '@/ui/sheet';
import {agentAddress} from './agent-setup';
import {ConnectAgent} from './connect-agent';
import {CreatedKey} from './key-dialogs';
import {PERMISSION_GROUPS, PERMISSION_LABELS, PERMISSION_ORDER, READ_ONLY, STARTING_POINTS, startingPoint, visitorsCanSteer, type StartingPoint} from './permissions';

/** What a new key is for. Only owners may give an agent access to the workspace. */
export function ChooseKey({onChoose, onClose}: {onChoose: (kind: 'app' | 'agent') => void; onClose: () => void}) {
  const isOwner = useOrganizations().current.role === 'owner';
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent title="New API key" description="What will use this key?" bodyClassName="space-y-2">
        <SheetChoice icon={<Server aria-hidden />} label="An app" description="Asks one API or Vapi channel" autoFocus onSelect={() => onChoose('app')} />
        <SheetChoice icon={<Bot aria-hidden />} label="An agent" disabled={!isOwner}
          description={isOwner ? 'Works in this organization, such as Claude Code' : 'Only an owner can create this key'} onSelect={() => onChoose('agent')} />
      </SheetContent>
    </Sheet>
  );
}

export function NewAgentKey({onCreated, onClose}: {onCreated: () => void; onClose: () => void}) {
  const orgId = useOrgId();
  const [name, setName] = useState('');
  const [permissions, setPermissions] = useState<KeyPermission[]>(READ_ONLY);
  const [days, setDays] = useState<KeyDays>(90);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedAgentKey | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(await createWorkspaceKey(orgId, {name: name.trim(), permissions, days, password}));
      onCreated();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  if (created) return <CreatedKey created={created} onClose={onClose}><ConnectAgent secret={created.key} address={agentAddress(created.address)} /></CreatedKey>;
  return (
    <FormSheet
      title="New agent key"
      description="An agent with this key works in this organization without signing in."
      action="Create key"
      busy={busy}
      disabled={!name.trim() || permissions.length === 0 || !password}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
    >
      <Field label="Name">{(props) => <Input {...props} autoFocus required maxLength={MAX_KEY_NAME} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder="Claude Code" />}</Field>
      <PermissionList value={permissions} disabled={busy} onChange={setPermissions} />
      <Field label="Expires after">
        {(props) => (
          <Select {...props} value={String(days)} disabled={busy} onValueChange={(value) => setDays(Number(value) as KeyDays)}
            options={KEY_DAYS.map((count) => ({value: String(count), label: `${count} days`}))} />
        )}
      </Field>
      <Field label="Your password" hint="Confirms that it is you.">
        {(props) => <PasswordInput {...props} required autoComplete="current-password" value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />}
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
      {PERMISSION_GROUPS.map(({title, names}) => (
        <div key={title} role="group" aria-label={title}>
          <p className="mb-2 text-xs text-muted">{title}</p>
          <div className="divide-y divide-border rounded-xl bg-background px-3.5">
            {names.map((name) => (
              <label key={name} className="flex cursor-pointer items-start gap-3 py-3">
                <Checkbox className="mt-0.5" checked={value.includes(name)} disabled={disabled}
                  onCheckedChange={(checked) => onChange(PERMISSION_ORDER.filter((item) => item === name ? checked === true : value.includes(item)))} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{PERMISSION_LABELS[name].label}</span>
                  <span className="block text-xs text-muted">{PERMISSION_LABELS[name].detail}</span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ))}
      {visitorsCanSteer(value) && (
        <Alert tone="warning" title="Use two keys for this">
          Visitors can write instructions aimed at an agent. With this key, such a text could change what the public sees. Give one key Conversations and another one Publish or Manage channels.
        </Alert>
      )}
    </fieldset>
  );
}
