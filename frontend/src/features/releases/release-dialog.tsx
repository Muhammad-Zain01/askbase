import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {deleteRelease, errorMessage, makeReleaseLive, publishRelease, type Release} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';
import {Field, Input} from '@/ui/input';
import {toast} from '@/ui/toast';
import {releaseLabel} from './target';

export type ReleaseAction = {kind: 'publish'} | {kind: 'live' | 'delete'; release: Release};

export function ReleaseDialog({action, onClose, onSuccess}: {
  action: ReleaseAction;
  onClose: () => void;
  onSuccess: (live: Release | null) => void;
}) {
  const orgId = useOrgId();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const deleting = action.kind === 'delete';
  const publishing = action.kind === 'publish';
  const label = publishing ? 'Publish release' : deleting ? 'Delete release' : 'Make live';

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action.kind === 'delete') {
        await deleteRelease(orgId, action.release.number);
        toast.success(`${releaseLabel(action.release)} deleted`);
        onSuccess(null);
      } else {
        const release = action.kind === 'publish' ? await publishRelease(orgId, name) : await makeReleaseLive(orgId, action.release.number);
        toast.success(`${releaseLabel(release)} is live`);
        onSuccess(release);
      }
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent closeDisabled={busy}>
        <form onSubmit={submit}>
          <DialogTitle>{publishing ? label : `${label}?`}</DialogTitle>
          <DialogDescription className="break-words">
            {publishing ? (
              'This makes a copy of the saved draft live immediately. Unsaved edits stay private. Public access stays as configured.'
            ) : deleting ? (
              <>Permanently delete <strong>{releaseLabel(action.release)}</strong> and its passages? You won’t be able to make it live again. Your draft and live release stay unchanged.</>
            ) : (
              <>Visitors will get answers from <strong>{releaseLabel(action.release)}</strong> immediately. You can switch back to the current release later.</>
            )}
          </DialogDescription>
          {publishing ? (
            <Field className="mt-4" label="Release name" optional hint="Leave blank to use the release number.">
              {(props) => <Input {...props} autoFocus maxLength={80} placeholder="e.g. December support guide" value={name} disabled={busy} onChange={(event) => setName(event.target.value)} />}
            </Field>
          ) : null}
          {error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" size="sm" disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant={deleting ? 'destructive' : 'primary'} size="sm" loading={busy}>{label}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
