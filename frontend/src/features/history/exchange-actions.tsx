import {ClipboardList, Ellipsis} from 'lucide-react';
import {useRef, useState} from 'react';
import type {Exchange} from '@/lib/api';
import {cn} from '@/lib/cn';
import {buttonVariants} from '@/ui/button-variants';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Sheet, SheetContent} from '@/ui/sheet';
import {PromoteForm} from './promote-form';

export function ExchangeActions({exchange, onPromoted}: {exchange: Exchange; onPromoted: () => void}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  return (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <Menu modal={false}>
        <MenuTrigger asChild>
          <button ref={trigger} type="button" aria-label="Message actions" className={cn(buttonVariants({variant: 'ghost', size: 'icon-sm'}), 'data-[state=open]:bg-fg/6')}>
            <Ellipsis aria-hidden />
          </button>
        </MenuTrigger>
        <MenuContent align="start" className="min-w-36" onCloseAutoFocus={(event) => { if (drawerOpen) event.preventDefault(); }}>
          <MenuItem onSelect={() => setDrawerOpen(true)}>
            <ClipboardList aria-hidden />
            Use as a test
          </MenuItem>
        </MenuContent>
      </Menu>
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
