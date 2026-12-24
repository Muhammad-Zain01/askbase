import * as DialogPrimitive from '@radix-ui/react-dialog';
import type {ReactNode} from 'react';
import {Alert} from './alert';
import {Button} from './button';
import {overlayStyle} from './overlay';

/** Asks before something is removed, disconnected or turned off: a small modal in the middle of the screen, over a page or
 * an open drawer. It keeps the full target and consequences readable, and stays open while the action runs. */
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
    <DialogPrimitive.Root open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={overlayStyle} />
        <DialogPrimitive.Content className="animate-pop fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-surface text-fg shadow-pop outline-none">
          <div className="min-h-0 space-y-4 overflow-y-auto p-(--pad)">
            <div className="space-y-1.5">
              <DialogPrimitive.Title className="font-heading text-base font-semibold tracking-tight wrap-anywhere">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-sm text-muted wrap-anywhere">{description}</DialogPrimitive.Description>
            </div>
            {children}
            {error && <Alert tone="danger">{error}</Alert>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 rounded-b-[inherit] border-t border-border bg-surface-alt px-(--pad) py-3.5">
            <DialogPrimitive.Close asChild><Button autoFocus variant="outline" disabled={busy}>Cancel</Button></DialogPrimitive.Close>
            <Button variant="destructive" loading={busy} onClick={onConfirm}>{action}</Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
