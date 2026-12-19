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
export function SheetContent({title, description, descriptionInBody, actions, footer, closeDisabled, children, className, bodyClassName, onCloseAutoFocus}: {
  title: ReactNode;
  description?: ReactNode;
  descriptionInBody?: boolean;
  actions?: ReactNode;
  footer?: ReactNode;
  closeDisabled?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  onCloseAutoFocus?: ComponentProps<typeof DialogPrimitive.Content>['onCloseAutoFocus'];
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayStyle} />
      <DialogPrimitive.Content
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={event => { if (closeDisabled) event.preventDefault(); }}
        onPointerDownOutside={event => { if (closeDisabled) event.preventDefault(); }}
        className={cn('animate-slide fixed inset-y-0 right-0 z-50 flex w-[min(34rem,100%)] flex-col border-l border-border bg-surface text-fg shadow-pop outline-none', className)}>
        <div className="flex max-h-[45dvh] shrink-0 items-start justify-between gap-4 overflow-y-auto border-b border-border px-(--pad) py-4">
          <div className="min-w-0">
            <DialogPrimitive.Title className="break-words font-heading text-base font-semibold tracking-tight">{title}</DialogPrimitive.Title>
            {!descriptionInBody && (
              <DialogPrimitive.Description className={description ? 'mt-0.5 break-words text-xs text-muted' : 'sr-only'}>
                {description ?? 'Details'}
              </DialogPrimitive.Description>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions}
            <DialogPrimitive.Close disabled={closeDisabled} className="focus-ring disabled:opacity-50 -mr-1.5 rounded-md p-1.5 text-muted hover:bg-fg/6 hover:text-fg" aria-label="Close">
              <X className="size-4" aria-hidden />
            </DialogPrimitive.Close>
          </div>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto p-(--pad)', bodyClassName)}>
          {descriptionInBody && <DialogPrimitive.Description className="break-words text-sm">{description}</DialogPrimitive.Description>}
          {children}
        </div>
        {footer ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-surface-alt px-(--pad) py-3.5">{footer}</div> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
