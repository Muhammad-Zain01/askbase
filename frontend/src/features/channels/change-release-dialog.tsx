import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {releaseLabel} from '@/features/releases/target';
import {useReleases} from '@/features/releases/use-releases';
import {errorMessage, setChannelRelease, type Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';
import {Field} from '@/ui/input';
import {Select, type SelectOption} from '@/ui/select';
import {toast} from '@/ui/toast';
import {CHANNEL_NAMES} from './status';

const LATEST = 'latest';

/**
 * Chooses the release one channel serves: an existing release, or the latest one as it is published. The releases
 * load when the dialog opens, so the Channels page itself still makes a single list request.
 */
export function ChangeReleaseDialog({channel, onClose, onChanged}: {
  channel: Channel;
  onClose: () => void;
  onChanged: (channel: Channel) => void;
}) {
  const orgId = useOrgId();
  const releases = useReleases();
  const [choice, setChoice] = useState(channel.releasePin === null ? LATEST : String(channel.releasePin));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const {name} = CHANNEL_NAMES[channel.kind];
  const options: SelectOption[] = [
    {value: LATEST, label: 'Follow latest', detail: 'newest release'},
    ...(releases.data ?? []).map((release) => ({value: String(release.number), label: releaseLabel(release)})),
  ];
  const unchanged = choice === (channel.releasePin === null ? LATEST : String(channel.releasePin));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || unchanged) return;
    setBusy(true);
    setError('');
    try {
      onChanged(await setChannelRelease(orgId, channel.kind, choice === LATEST ? null : Number(choice)));
      toast.success(`${name} release changed`);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent closeDisabled={busy}>
        <form onSubmit={(event) => void submit(event)}>
          <DialogTitle>Change release for {name}</DialogTitle>
          <DialogDescription>
            Visitors on this channel are answered from the release you choose. Other channels are not affected.
          </DialogDescription>
          <div className="mt-4 space-y-3">
            {releases.error ? <Alert tone="danger">{releases.error}</Alert> : null}
            <Field label="Release">
              {(props) => <Select {...props} value={choice} onValueChange={setChoice} options={options} disabled={busy || !releases.data} />}
            </Field>
            {error ? <Alert tone="danger">{error}</Alert> : null}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" size="sm" disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="submit" size="sm" loading={busy} disabled={unchanged || !releases.data}>Change release</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
