import * as SelectPrimitive from '@radix-ui/react-select';
import {Check, ChevronsUpDown} from 'lucide-react';
import {Fragment, type ReactNode} from 'react';
import {cn} from '@/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  /** Muted text at the right of the option, such as an identifier. Shown in the list, not in the closed box. */
  detail?: string;
  /** Options with the same group are listed together under that heading, in the order they first appear. */
  group?: string;
  /** A dot, icon or avatar shown before the label. */
  icon?: ReactNode;
}

function groupOptions(options: SelectOption[]): {group: string | undefined; options: SelectOption[]}[] {
  const groups: {group: string | undefined; options: SelectOption[]}[] = [];
  for (const option of options) {
    const existing = groups.find((entry) => entry.group === option.group);
    if (existing) existing.options.push(option);
    else groups.push({group: option.group, options: [option]});
  }
  return groups;
}

/**
 * A drop-down choice, drawn as a raised key: <Select value={x} onValueChange={set} options={[{value, label}]} />. Option values cannot be
 * empty strings (Radix keeps '' for "nothing chosen"). Takes the props <Field> passes, so it gets its label and help.
 */
export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  id,
  disabled,
  prefix,
  pill = false,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: {
  value?: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
  /** Muted text before the value, for toolbars: "Status: Active". */
  prefix?: ReactNode;
  /** A round filter in a toolbar, as wide as its value. */
  pill?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: boolean;
}) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        className={cn('bevel-neutral pressable focus-ring inline-flex h-(--control-h) rounded-lg text-fg disabled:cursor-not-allowed disabled:opacity-55 aria-invalid:border-danger w-full items-center justify-between gap-2 px-3 text-left text-sm data-[placeholder]:text-muted', pill && 'w-auto min-w-36 rounded-full px-3.5', className)}
      >
        <span className="flex min-w-0 items-center gap-1.5 [&>span]:truncate">
          {prefix ? <span className="text-muted">{prefix}</span> : null}
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon>
          <ChevronsUpDown className="size-4 shrink-0 text-muted" aria-hidden />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={4} className="animate-pop z-50 min-w-(--radix-select-trigger-width) max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border border-border bg-surface text-fg shadow-pop">
          <SelectPrimitive.Viewport className="max-h-[min(20rem,var(--radix-select-content-available-height))] p-1.5">
            {groupOptions(options).map(({group, options: items}, index) => (
              <Fragment key={group ?? `ungrouped-${index}`}>
                {index > 0 ? <SelectPrimitive.Separator className="-mx-1.5 my-1.5 h-px bg-border" /> : null}
                <SelectPrimitive.Group>
                  {group ? <SelectPrimitive.Label className="px-2.5 pb-1 pt-1.5 text-2xs font-medium text-muted">{group}</SelectPrimitive.Label> : null}
                  {items.map((option) => (
                    <SelectPrimitive.Item
                      key={option.value}
                      value={option.value}
                      className="relative flex h-8 cursor-pointer select-none items-center gap-2 rounded-md pl-2.5 pr-8 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-fg/6 data-[state=checked]:font-medium [&>span]:truncate"
                    >
                      {option.icon}
                      <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                      {option.detail ? <span className="ml-auto truncate pl-4 font-mono text-2xs text-muted">{option.detail}</span> : null}
                      <SelectPrimitive.ItemIndicator className="absolute right-2.5">
                        <Check className="size-4 text-primary" aria-hidden />
                      </SelectPrimitive.ItemIndicator>
                    </SelectPrimitive.Item>
                  ))}
                </SelectPrimitive.Group>
              </Fragment>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
