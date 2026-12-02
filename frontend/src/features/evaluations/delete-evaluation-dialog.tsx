import {useState} from 'react';
import {errorMessage} from '@/lib/api/http';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';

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
    <Dialog open onOpenChange={(open) => { if (!open && !deleting) onClose(); }}>
      <DialogContent>
        <DialogTitle>Delete this {kind}?</DialogTitle>
        <p className="mt-2 max-h-24 overflow-y-auto break-words text-sm font-medium">{label}</p>
        <DialogDescription>
          {kind === 'question'
            ? 'This removes the question from future evaluations. Existing runs keep their copy.'
            : 'This permanently deletes the report and its saved results.'}
        </DialogDescription>
        {error ? <Alert tone="danger" className="mt-4">{error}</Alert> : null}
        <DialogFooter>
          <Button autoFocus variant="outline" disabled={deleting} onClick={onClose}>Cancel</Button>
          <Button variant="destructive" loading={deleting} onClick={() => void confirm()}>Delete {kind}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
