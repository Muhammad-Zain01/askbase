import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, MAX_CHANNEL_NAME, updateChannel, type Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';

export function RenameChannelDialog({channel, onClose, onChanged}: {channel: Channel; onClose: () => void; onChanged: (channel: Channel) => void}) {
  const orgId = useOrgId();
  const [name, setName] = useState(channel.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trimmed = name.trim();
  const ready = !!trimmed && trimmed !== channel.name;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError('');
    try {
      onChanged(await updateChannel(orgId, channel.id, {name: trimmed}));
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <FormSheet title="Rename channel" description="Shown in the channel list and in Conversations." action="Save" busy={busy} disabled={!ready} onClose={onClose} onSubmit={(event) => void submit(event)}>
      <fieldset disabled={busy} className="min-w-0">
        <Field label="Name" info="Each name is used once.">
          {(props) => <Input {...props} autoFocus maxLength={MAX_CHANNEL_NAME} value={name} onChange={(event) => { setError(''); setName(event.target.value); }} />}
        </Field>
      </fieldset>
      {error && <Alert tone="danger">{error}</Alert>}
    </FormSheet>
  );
}
