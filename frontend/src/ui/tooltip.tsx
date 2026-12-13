import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import type {ReactNode} from 'react';
import {Kbd} from './kbd';

/** Wrap the app once in <TooltipProvider>; then <Tooltip label="Save"><Button/></Tooltip> anywhere. */
export const TooltipProvider = ({children}: {children: ReactNode}) => <TooltipPrimitive.Provider delayDuration={300}>{children}</TooltipPrimitive.Provider>;

export function Tooltip({label, shortcut, children, side = 'top'}: {label: ReactNode; shortcut?: string; children: ReactNode; side?: 'top' | 'right' | 'bottom' | 'left'}) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content side={side} sideOffset={6} className="animate-pop z-50 flex items-center gap-1.5 rounded-sm bg-fg px-1.5 py-1 text-2xs font-medium text-background">
          {label}
          {shortcut ? <Kbd className="border-background/20 bg-none bg-background/10 text-background/80 shadow-none">{shortcut}</Kbd> : null}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
