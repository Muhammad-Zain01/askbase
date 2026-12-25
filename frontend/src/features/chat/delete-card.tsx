import {useState} from 'react';
import type {Confirmation, ConfirmationAnswer} from '@/lib/api';
import {errorMessage} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {RecordFields} from '@/ui/record-fields';

/** How a request ended. "deleting" is only read from a saved chat, when the server stopped before it heard back. */
const outcome = (status: Confirmation['status'], app: string) => ({
  waiting: '',
  deleted: `Deleted. You can restore it from the deleted records in ${app}.`,
  cancelled: 'Cancelled. Nothing was deleted.',
  expired: 'This request expired. Nothing was deleted. Ask again to delete the record.',
  failed: 'Nothing was deleted.',
  deleting: `${app} did not confirm the delete. Check the record there before trying again.`,
  unconfirmed: `${app} did not confirm the delete. Check the record there before trying again.`,
})[status];

/** A delete the assistant asked for. Only this button sends it, and the server accepts one answer. */
export function DeleteCard({confirmation, onAnswer}: {confirmation: Confirmation; onAnswer: (answer: ConfirmationAnswer) => Promise<void>}) {
  const [pending, setPending] = useState<ConfirmationAnswer | null>(null);
  const [error, setError] = useState<string>();
  const {status, label, app, record} = confirmation;

  async function answer(next: ConfirmationAnswer) {
    setPending(next);
    setError(undefined);
    try {
      await onAnswer(next);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-label={label} className="mt-3 max-w-md rounded-xl bg-fg/5 p-4">
      <h3 className="mb-3 text-sm font-semibold">{label} <span className="font-normal text-muted">in {app}</span></h3>
      <RecordFields record={record} />
      {error && <Alert tone="danger" className="mt-3">{error}</Alert>}
      {status === 'waiting' ? (
        <div className="mt-4 flex gap-2">
          <Button variant="destructive" size="sm" loading={pending === 'delete'} disabled={pending !== null} onClick={() => void answer('delete')}>
            {pending === 'delete' ? 'Deleting…' : 'Delete'}
          </Button>
          <Button variant="outline" size="sm" loading={pending === 'cancel'} disabled={pending !== null} onClick={() => void answer('cancel')}>Cancel</Button>
        </div>
      ) : !(error && (status === 'failed' || status === 'expired')) && <p role="status" className="mt-3 text-xs text-muted">{outcome(status, app)}</p>}
    </section>
  );
}
