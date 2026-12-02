import {useState} from 'react';
import type {ChatSession} from '@/lib/api';
import {errorMessage} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';

/** Asks before deleting a conversation, since its messages cannot be brought back. */
export function DeleteSessionDialog({session, onDelete, onClose}: {session: ChatSession | null; onDelete: (session: ChatSession) => Promise<void>; onClose: () => void}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (deleting) return;
    setError(null);
    onClose();
  };

  const confirm = async () => {
    if (!session) return;
    setDeleting(true);
    setError(null);
    try {
      await onDelete(session);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={session !== null} onOpenChange={(open) => (open ? undefined : close())}>
      {session ? (
        <DialogContent>
          <DialogTitle>Delete this conversation?</DialogTitle>
          <DialogDescription>
            “<span className="font-medium text-fg">{session.title}</span>” and all of its messages will be deleted. This cannot be undone.
          </DialogDescription>
          {error ? (
            <Alert tone="danger" className="mt-4">
              {error}
            </Alert>
          ) : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={deleting}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="destructive" loading={deleting} onClick={() => void confirm()}>
              Delete conversation
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
