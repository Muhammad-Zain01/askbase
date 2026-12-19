import {useState} from 'react';
import type {ChatSession} from '@/lib/api';
import {errorMessage} from '@/lib/api';
import {ConfirmSheet} from '@/ui/confirm-sheet';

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

  return session ? (
    <ConfirmSheet
      title="Delete this conversation?"
      description={<>“<strong>{session.title}</strong>” and all of its messages will be deleted. This cannot be undone.</>}
      action="Delete conversation"
      busy={deleting}
      error={error}
      onClose={close}
      onConfirm={() => void confirm()}
    />
  ) : null;
}
