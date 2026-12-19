import type {ReactNode} from 'react';
import {Alert} from './alert';
import {Button} from './button';
import {Sheet, SheetClose, SheetContent} from './sheet';

/** Keep the full target and consequences readable before a destructive action. */
export function ConfirmSheet({title, description, children, action, busy, error, onClose, onConfirm}: {
  title: string;
  description: ReactNode;
  children?: ReactNode;
  action: string;
  busy: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Sheet open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <SheetContent
        title={title}
        description={description}
        descriptionInBody
        closeDisabled={busy}
        bodyClassName="space-y-4"
        footer={
          <>
            <SheetClose asChild><Button autoFocus variant="outline" disabled={busy}>Cancel</Button></SheetClose>
            <Button variant="destructive" loading={busy} onClick={onConfirm}>{action}</Button>
          </>
        }
      >
        {children}
        {error && <Alert tone="danger">{error}</Alert>}
      </SheetContent>
    </Sheet>
  );
}
