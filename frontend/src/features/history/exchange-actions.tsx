import * as Menu from '@radix-ui/react-dropdown-menu';
import {ClipboardList, Ellipsis} from 'lucide-react';
import {useRef, useState} from 'react';
import type {Exchange} from '@/lib/api';
import {cn} from '@/lib/cn';
import {buttonVariants} from '@/ui/button-variants';
import {Sheet, SheetContent} from '@/ui/sheet';
import {PromoteForm} from './promote-form';

export function ExchangeActions({exchange, onPromoted}: {exchange: Exchange; onPromoted: () => void}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <Menu.Root modal={false}>
        <Menu.Trigger ref={trigger} aria-label="Message actions"
          className={cn(buttonVariants({variant: 'ghost', size: 'icon-sm'}), 'data-[state=open]:bg-surface-alt')}>
          <Ellipsis aria-hidden />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="end" sideOffset={4} collisionPadding={8}
            className="animate-pop z-50 min-w-36 rounded-md border border-border bg-surface p-1 text-fg shadow-pop"
            onCloseAutoFocus={(event) => { if (drawerOpen) event.preventDefault(); }}>
            <Menu.Item onSelect={() => setDrawerOpen(true)}
              className="flex cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-alt">
              <ClipboardList className="size-4 text-muted" aria-hidden />
              Use as a test
            </Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <SheetContent title="Use as a test" description="Turn this visitor question into a draft evaluation question."
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}>
        <PromoteForm exchange={exchange} onDone={onPromoted} />
      </SheetContent>
    </Sheet>
  );
}
