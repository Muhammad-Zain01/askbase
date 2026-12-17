import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import {Check, Minus} from 'lucide-react';
import type {ComponentProps} from 'react';
import {cn} from '@/lib/cn';

/**
 * A checkbox: a 16px box that fills with the primary colour when on. `checked="indeterminate"` shows a dash (a
 * select-all over a partly chosen list). Give it a `name` inside a form and it submits like a native checkbox ("on"
 * by default). Name it with a wrapping <label> or `aria-label`.
 */
export function Checkbox({className, ...props}: ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        'focus-ring group grid size-4 shrink-0 place-items-center rounded-[5px] border border-(--edge-strong) bg-surface text-primary-text shadow-xs transition-colors hover:border-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="grid place-items-center">
        <Check className="size-3 group-data-[state=indeterminate]:hidden" strokeWidth={3} aria-hidden />
        <Minus className="hidden size-3 group-data-[state=indeterminate]:block" strokeWidth={3} aria-hidden />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
