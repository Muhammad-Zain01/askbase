import {useId, type FormEventHandler, type ReactNode} from 'react';
import {Button} from './button';
import {Sheet, SheetClose, SheetContent} from './sheet';

/** A single-step form with its submit button pinned below the scrolling fields. */
export function FormSheet({title, description, action, busy, disabled, noValidate, children, onSubmit, onClose}: {
  title: string;
  description: ReactNode;
  action: string;
  busy: boolean;
  disabled: boolean;
  noValidate?: boolean;
  children: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
}) {
  const formId = useId();
  return (
    <Sheet open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <SheetContent
        title={title}
        description={description}
        closeDisabled={busy}
        footer={
          <>
            <SheetClose asChild><Button variant="outline" disabled={busy}>Cancel</Button></SheetClose>
            <Button type="submit" form={formId} loading={busy} disabled={disabled}>{action}</Button>
          </>
        }
      >
        <form id={formId} noValidate={noValidate} onSubmit={onSubmit} className="space-y-4">{children}</form>
      </SheetContent>
    </Sheet>
  );
}
