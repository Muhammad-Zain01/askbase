import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {overlayStyle} from './overlay';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

/**
 * The drawer: a full-height panel that slides in from the right edge with the details of a row or a form. It has a
 * fixed header, a scrolling body and, with `footer`, a fixed row of actions. `bodyClassName` styles the scrolling body
 * (pass 'p-0' when the content brings its own padding).
 */
export function SheetContent({title, description, footer, children, className, bodyClassName, onCloseAutoFocus}: {
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  onCloseAutoFocus?: ComponentProps<typeof DialogPrimitive.Content>['onCloseAutoFocus'];
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayStyle} />
      <DialogPrimitive.Content onCloseAutoFocus={onCloseAutoFocus}
        className={cn('animate-slide fixed inset-y-0 right-0 z-50 flex w-[min(36rem,100%)] flex-col border-l border-border bg-surface text-fg shadow-pop outline-none sm:rounded-l-lg', className)}>
        <div className="flex items-start justify-between gap-4 border-b border-border px-(--pad) py-6">
          <div className="min-w-0">
            <DialogPrimitive.Title className="truncate font-heading text-xl font-semibold tracking-[-0.015em]">{title}</DialogPrimitive.Title>
            {description ? <DialogPrimitive.Description className="mt-1 break-words text-sm text-muted">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">Details</DialogPrimitive.Description>}
          </div>
          <DialogPrimitive.Close className="focus-ring -mr-1.5 rounded-md p-1.5 text-muted hover:bg-surface-alt hover:text-fg" aria-label="Close">
            <X className="size-4.5" aria-hidden />
          </DialogPrimitive.Close>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-(--pad) py-6', bodyClassName)}>{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background px-(--pad) py-4">{footer}</div> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
