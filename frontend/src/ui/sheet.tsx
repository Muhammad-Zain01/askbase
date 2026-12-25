import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {overlayStyle} from './overlay';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

/**
 * The drawer: a rounded panel that slides in at the right, with a gap around it, for the details of a row or a form. It
 * has a fixed header, a scrolling body and, with `footer`, a fixed row of actions. `className` can set another width; it
 * never touches the edges. `bodyClassName` styles the scrolling body (pass 'p-0' when the content brings its own padding).
 */
export function SheetContent({title, description, actions, footer, closeDisabled, children, className, bodyClassName, onCloseAutoFocus}: {
  title: ReactNode;
  description?: ReactNode;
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
        className={cn('animate-slide fixed inset-y-2 right-2 z-50 flex w-136 max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-2xl bg-surface text-fg shadow-pop outline-none',
          'md:inset-y-3 md:right-3 md:max-w-[calc(100%-1.5rem)]', className)}>
        <div className="flex max-h-[45dvh] shrink-0 items-start justify-between gap-4 overflow-y-auto px-(--pad) py-4">
          <div className="min-w-0">
            <DialogPrimitive.Title className="break-words font-heading text-base font-semibold tracking-tight">{title}</DialogPrimitive.Title>
            <DialogPrimitive.Description className={description ? 'mt-0.5 break-words text-xs text-muted' : 'sr-only'}>
              {description ?? 'Details'}
            </DialogPrimitive.Description>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {actions}
            <DialogPrimitive.Close disabled={closeDisabled} className="focus-ring disabled:opacity-50 -mr-1.5 rounded-full p-2 text-muted hover:bg-fg/6 hover:text-fg" aria-label="Close">
              <X className="size-4" aria-hidden />
            </DialogPrimitive.Close>
          </div>
        </div>
        <div className={cn('relative min-h-0 flex-1 overflow-y-auto px-(--pad) pt-1 pb-(--pad)', bodyClassName)}>
          {children}
        </div>
        {footer ? <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border px-(--pad) py-3.5">{footer}</div> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
