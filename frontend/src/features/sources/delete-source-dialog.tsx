import {useState} from 'react';
import {errorMessage} from '@/lib/api';
import {ConfirmSheet} from '@/ui/confirm-sheet';

export function DeleteSourceDialog({
  label,
  kind,
  onClose,
  onDelete,
}: {
  label: string;
  kind: 'document' | 'website' | 'page';
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    setDeleting(true);
    setError('');
    try {
      await onDelete();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setDeleting(false);
    }
  };

  return (
    <ConfirmSheet
      title={`Delete ${kind}?`}
      description={`This permanently removes the ${kind === 'website' ? 'website and all its indexed pages' : kind === 'page' ? 'page and its passages' : 'document and its searchable passages'}. It cannot be undone.`}
      action={`Delete ${kind}`}
      busy={deleting}
      error={error}
      onClose={onClose}
      onConfirm={() => void confirm()}
    >
      <p className="break-all rounded-md border border-border bg-surface-alt px-2.5 py-1.5 font-mono text-xs">{label}</p>
    </ConfirmSheet>
  );
}
