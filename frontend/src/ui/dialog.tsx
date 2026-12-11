import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import type {HTMLAttributes} from 'react';
import {cn} from '@/lib/cn';
import {overlayStyle} from './overlay';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

/** A centred window over the app for something that needs an answer: a confirmation, a short form. */
export function DialogContent({className, children, closeDisabled, ...props}: DialogPrimitive.DialogContentProps & {closeDisabled?: boolean}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayStyle} />
      <DialogPrimitive.Content
        className={cn('animate-pop fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border border-border bg-surface p-5 text-fg shadow-pop outline-none', className)}
        {...props}
      >
        {children}
        <DialogPrimitive.Close disabled={closeDisabled} className="focus-ring absolute right-3 top-3 rounded-sm p-1 text-muted hover:bg-surface-alt hover:text-fg disabled:opacity-50" aria-label="Close">
          <X className="size-4" aria-hidden />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export const DialogTitle = ({className, ...props}: DialogPrimitive.DialogTitleProps) => <DialogPrimitive.Title className={cn('font-heading text-base font-semibold tracking-tight', className)} {...props} />;
export const DialogDescription = ({className, ...props}: DialogPrimitive.DialogDescriptionProps) => (
  <DialogPrimitive.Description className={cn('mt-1 text-sm text-muted', className)} {...props} />
);
export const DialogFooter = ({className, ...props}: HTMLAttributes<HTMLDivElement>) => <div className={cn('mt-5 flex justify-end gap-2', className)} {...props} />;
