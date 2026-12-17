import * as MenuPrimitive from '@radix-ui/react-dropdown-menu';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '@/lib/cn';

/** A drop-down list of commands: <Menu><MenuTrigger asChild><Button/></MenuTrigger><MenuContent>...</MenuContent></Menu>. */
export const Menu = MenuPrimitive.Root;
export const MenuTrigger = MenuPrimitive.Trigger;

export function MenuContent({className, align = 'start', sideOffset = 4, ...props}: ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content align={align} sideOffset={sideOffset} collisionPadding={8}
        className={cn('animate-pop z-50 min-w-48 max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-surface p-1.5 text-fg shadow-pop', className)}
        {...props} />
    </MenuPrimitive.Portal>
  );
}

const itemStyle = 'flex h-8 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-fg/6 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted';

/** One command. `tone="danger"` for deleting; `asChild` to make it a <Link>. */
export function MenuItem({className, tone, ...props}: ComponentProps<typeof MenuPrimitive.Item> & {tone?: 'danger'}) {
  return <MenuPrimitive.Item className={cn(itemStyle, tone === 'danger' && 'text-danger [&_svg]:text-danger data-[highlighted]:bg-danger/7', className)} {...props} />;
}

/** A small heading over a group of items, or a block of text such as the signed-in account. */
export function MenuLabel({className, ...props}: ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label className={cn('px-2.5 pt-1.5 pb-1 text-2xs font-medium text-muted', className)} {...props} />;
}

export const MenuSeparator = () => <MenuPrimitive.Separator className="-mx-1.5 my-1.5 h-px bg-border" />;

/** Muted text at the right of an item: a shortcut, a count, a role. */
export const MenuHint = ({children}: {children: ReactNode}) => <span className="ml-auto pl-4 text-2xs text-muted">{children}</span>;
