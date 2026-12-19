import {useState} from 'react';
import {errorMessage} from '@/lib/api/http';
import {ConfirmSheet} from '@/ui/confirm-sheet';

export function DeleteEvaluationDialog({kind, label, onDelete, onClose}: {
  kind: 'question' | 'report';
  label: string;
  onDelete: () => Promise<void>;
  onClose: () => void;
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
      title={`Delete this ${kind}?`}
      description={kind === 'question'
        ? 'This removes the question from future evaluations. Existing runs keep their copy.'
        : 'This permanently deletes the report and its saved results.'}
      action={`Delete ${kind}`}
      busy={deleting}
      error={error}
      onClose={onClose}
      onConfirm={() => void confirm()}
    >
      <p className="break-words text-sm font-medium">{label}</p>
    </ConfirmSheet>
  );
}
