import {useState, type FormEvent, type ReactNode} from 'react';
import {Link} from 'react-router';
import {CopyField} from '@/features/channels/copy-field';
import {useChannels} from '@/features/channels/use-channels';
import {useOrgId} from '@/features/organizations/organization-context';
import {createApiKey, errorMessage, MAX_KEY_NAME, revokeApiKey, type ApiKey, type CreatedApiKey} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Sheet, SheetClose, SheetContent} from '@/ui/sheet';
import {toast} from '@/ui/toast';

/** Creates a channel key and then shows it, once. With `channelId` the key is for that channel; without it the person picks one. */
export function NewKey({channelId, onCreated, onClose}: {channelId?: string; onCreated: () => void; onClose: () => void}) {
  const orgId = useOrgId();
  const channels = useChannels(channelId === undefined);
  const choices = channels.data?.filter((channel) => 'keys' in channel);
  const [picked, setPicked] = useState<string>();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const target = channelId ?? picked ?? (choices?.length === 1 ? choices[0]!.id : undefined);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !target) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(await createApiKey(orgId, target, name.trim()));
      onCreated();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (created) return <CreatedKey created={created} onClose={onClose} />;
  return (
    <FormSheet
      title="New API key"
      description="Choose a name that identifies the app or server using this key."
      action="Create key"
      busy={busy}
      disabled={!name.trim() || !target}
      onClose={onClose}
      onSubmit={(event) => void submit(event)}
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {channels.error && <Alert tone="danger" title="Could not load your channels" action={<Button type="button" variant="outline" size="sm" onClick={channels.reload}>Try again</Button>}>{channels.error}</Alert>}
      <Field label="Name">{(props) => <Input {...props} autoFocus required maxLength={MAX_KEY_NAME} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder="Website backend" />}</Field>
      {channelId === undefined && (choices?.length === 0 ? (
        <Alert tone="warning" title="No channel uses keys yet">
          <Link to="/channels" className="text-link">Add an API or Vapi channel</Link>, then create its key.
        </Alert>
      ) : (
        <Field label="Channel" hint="The key answers through this channel only.">
          {(props) => (
            <Select {...props} value={target} onValueChange={setPicked} disabled={busy || !choices} placeholder={channels.loading ? 'Loading channels…' : 'Choose a channel'}
              options={(choices ?? []).map((channel) => ({value: channel.id, label: channel.name}))} />
          )}
        </Field>
      ))}
    </FormSheet>
  );
}

export function CreatedKey({created, onClose, children}: {created: CreatedApiKey; onClose: () => void; children?: ReactNode}) {
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent
        title="Copy your key now"
        description={`Key “${created.name}” was created.`}
        bodyClassName="space-y-4"
        footer={<SheetClose asChild><Button>Done</Button></SheetClose>}
      >
        <Alert tone="warning">This key is shown only once. Store it securely. If you lose it, revoke it and create another.</Alert>
        <CopyField label="Key" value={created.key} />
        {children}
      </SheetContent>
    </Sheet>
  );
}

export function RevokeKey({apiKey, channelId, onRevoked, onClose}: {apiKey: ApiKey; channelId: string | null; onRevoked: () => void; onClose: () => void}) {
  const orgId = useOrgId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await revokeApiKey(orgId, channelId, apiKey.id);
      toast.success('Key revoked');
      onRevoked();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  };

  return (
    <ConfirmSheet
      title={`Revoke ${apiKey.name}?`}
      description="Anything using this key stops working straight away. This cannot be undone."
      action="Revoke key"
      busy={busy}
      error={error}
      onClose={onClose}
      onConfirm={() => void confirm()}
    />
  );
}
