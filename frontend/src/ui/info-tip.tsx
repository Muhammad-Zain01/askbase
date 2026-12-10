import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import {Info} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {cn} from '@/lib/cn';

/**
 * A small "i" button that keeps background information out of the way until someone asks for it. It opens on hover,
 * keyboard focus and click or tap. Keep anything the person needs in order to act visible on the page instead.
 */
export function InfoTip({label, children, side = 'top', className}: {label: string; children: ReactNode; side?: 'top' | 'right' | 'bottom' | 'left'; className?: string}) {
  const [open, setOpen] = useState(false);
  return (
    <TooltipPrimitive.Root open={open} onOpenChange={setOpen} delayDuration={100}>
      <TooltipPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={`About ${label}`}
          // Radix closes a tooltip when its trigger is pressed; preventing the default keeps it open for taps.
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }}
          className={cn('focus-ring inline-flex size-5 shrink-0 items-center justify-center rounded-full align-middle text-muted/70 transition-colors hover:text-primary', className)}
        >
          <Info className="size-3.5" aria-hidden />
        </button>
      </TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          collisionPadding={12}
          onPointerDownOutside={() => setOpen(false)}
          className="animate-pop z-[60] max-w-72 space-y-1.5 rounded-md border border-border bg-surface px-3 py-2.5 text-left font-sans text-xs font-normal normal-case tracking-normal text-fg shadow-pop"
        >
          {children}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
