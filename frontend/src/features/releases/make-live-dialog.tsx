import {useState} from 'react';
import type {Release} from '@/lib/api/releases';
import {errorMessage} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';

/** Asks before moving what visitors are answered from. */
export function MakeLiveDialog({release, onConfirm, onClose}: {release: Release | null; onConfirm: (release: Release) => Promise<void>; onClose: () => void}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!release) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(release);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={release !== null} onOpenChange={(open) => (open ? undefined : close())}>
      {release ? (
        <DialogContent>
          <DialogTitle>Make release {release.number} live?</DialogTitle>
          <DialogDescription>Visitors are answered from this release straight away. Nothing is deleted, so you can switch back at any time.</DialogDescription>
          {error ? (
            <Alert tone="danger" className="mt-4">
              {error}
            </Alert>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button loading={busy} onClick={() => void confirm()}>
              Make release {release.number} live
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
