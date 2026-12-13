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
        <DialogDescription>
          This permanently removes the {kind === 'website' ? 'website and all its indexed pages' : kind === 'page' ? 'page and its passages' : 'document and its searchable passages'}. It cannot be undone.
        </DialogDescription>
        <p className="mt-3 break-all rounded-md border border-border bg-surface-alt px-2.5 py-1.5 font-mono text-xs">{label}</p>
        {error ? (
          <Alert tone="danger" className="mt-3">
            {error}
          </Alert>
        ) : null}
        <DialogFooter>
          <Button autoFocus variant="outline" size="sm" disabled={deleting} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" size="sm" loading={deleting} onClick={() => void confirm()}>
            Delete {kind}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
