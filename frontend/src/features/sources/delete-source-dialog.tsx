import {useState} from 'react';
import {errorMessage} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';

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
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !deleting) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle>Delete {kind}?</DialogTitle>
        <DialogDescription className="break-words">
          This permanently removes {label} and {kind === 'website' ? 'all its indexed pages' : 'its searchable passages'}.
        </DialogDescription>
        {error ? (
          <Alert tone="danger" className="mt-4">
            {error}
          </Alert>
        ) : null}
        <DialogFooter>
          <Button autoFocus variant="outline" disabled={deleting} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" loading={deleting} onClick={() => void confirm()}>
            Delete {kind}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
