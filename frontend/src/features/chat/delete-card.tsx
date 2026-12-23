import {useState} from 'react';
import type {Confirmation, ConfirmationAnswer} from '@/lib/api';
import {errorMessage} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';

const FIELDS: Record<string, string> = {name: 'Name', title: 'Title', email: 'Email', domain: 'Domain', stage: 'Stage', status: 'Status', dueDate: 'Due', created: 'Created'};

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
    <section aria-label={label} className="mt-3 max-w-md rounded-lg border border-border bg-surface">
      <h3 className="border-b border-border px-3.5 py-2.5 text-sm font-medium">{label} <span className="font-normal text-muted">in {app}</span></h3>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 px-3.5 py-3 text-sm">
        {Object.entries(record).map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-muted">{FIELDS[key] ?? key}</dt>
            <dd className="wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>
      {error && <Alert tone="danger" className="mx-3.5 mb-3">{error}</Alert>}
      {status === 'waiting' ? (
        <div className="flex gap-2 px-3.5 pb-3.5">
          <Button variant="destructive" size="sm" loading={pending === 'delete'} disabled={pending !== null} onClick={() => void answer('delete')}>
            {pending === 'delete' ? 'Deleting…' : 'Delete'}
          </Button>
          <Button variant="outline" size="sm" loading={pending === 'cancel'} disabled={pending !== null} onClick={() => void answer('cancel')}>Cancel</Button>
        </div>
      ) : !(error && (status === 'failed' || status === 'expired')) && <p role="status" className="px-3.5 pb-3 text-xs text-muted">{outcome(status, app)}</p>}
    </section>
  );
}
