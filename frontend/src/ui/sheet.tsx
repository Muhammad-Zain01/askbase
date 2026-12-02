import * as DialogPrimitive from '@radix-ui/react-dialog';
import {X} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '@/lib/cn';
import {overlayStyle} from './overlay';

export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

/**
 * A panel that slides in from the right edge: the details of a row, a form to create something. The page behind stays
 * in view. `footer` sticks to the bottom (put the actions there). `bodyClassName` styles the scrolling body (pass
 * 'p-0' when the content brings its own padding).
 */
export function SheetContent({title, description, footer, children, className, bodyClassName}: {title: ReactNode; description?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className={overlayStyle} />
      <DialogPrimitive.Content className={cn('animate-slide fixed inset-y-2 right-2 z-50 flex w-[min(28rem,calc(100%-1rem))] flex-col rounded-lg border border-border bg-surface text-fg shadow-pop outline-none', className)}>
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <DialogPrimitive.Title className="truncate font-heading text-base font-semibold tracking-tight">{title}</DialogPrimitive.Title>
            {description ? <DialogPrimitive.Description className="mt-0.5 text-xs text-muted">{description}</DialogPrimitive.Description> : <DialogPrimitive.Description className="sr-only">Details</DialogPrimitive.Description>}
          </div>
          <DialogPrimitive.Close className="focus-ring rounded-sm p-1 text-muted hover:bg-surface-alt hover:text-fg" aria-label="Close">
            <X className="size-4" aria-hidden />
          </DialogPrimitive.Close>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div> : null}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
