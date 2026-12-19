import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {versionLabel} from '@/features/versions/target';
import {useVersions} from '@/features/versions/use-versions';
import {errorMessage, setChannelVersion, type Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {FormSheet} from '@/ui/form-sheet';
import {Field} from '@/ui/input';
import {Select, type SelectOption} from '@/ui/select';
import {toast} from '@/ui/toast';

const LATEST = 'latest';

/**
 * Chooses the version one channel serves: an existing version, or the latest one as it is published. The versions
 * load when the drawer opens, so the Channels page itself still makes a single list request.
 */
export function ChangeVersionDialog({channel, onClose, onChanged}: {
  channel: Channel;
  onClose: () => void;
  onChanged: (channel: Channel) => void;
}) {
  const orgId = useOrgId();
  const versions = useVersions();
  const [choice, setChoice] = useState(channel.versionPin === null ? LATEST : String(channel.versionPin));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const {name} = channel;
  const options: SelectOption[] = [
    {value: LATEST, label: 'Follow latest', detail: 'newest version'},
    ...(versions.data ?? []).map((version) => ({value: String(version.number), label: versionLabel(version)})),
  ];
  const unchanged = choice === (channel.versionPin === null ? LATEST : String(channel.versionPin));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || unchanged) return;
    setBusy(true);
    setError('');
    try {
      onChanged(await setChannelVersion(orgId, channel.id, choice === LATEST ? null : Number(choice)));
      toast.success(`${name} version changed`);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <FormSheet
      title={`Change version for ${name}`}
      description="Follow latest moves this channel to every newly published version. Choose a named version to pin it until you change it here. Other channels stay as they are."
      action="Change version"
      busy={busy}
      disabled={unchanged || !versions.data}
      onClose={onClose}
      onSubmit={event => void submit(event)}
    >
      {versions.error && <Alert tone="danger">{versions.error}</Alert>}
      <Field label="Version">
        {(props) => <Select {...props} value={choice} onValueChange={setChoice} options={options} disabled={busy || !versions.data} />}
      </Field>
      {error && <Alert tone="danger">{error}</Alert>}
    </FormSheet>
  );
}
