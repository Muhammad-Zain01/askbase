import {useState, type ReactElement} from 'react';
import {ConnectionEditor} from '@/features/settings/connection-editor';
import {WebSetup} from '@/features/tools/web-setup';
import type {Integration} from '@/lib/api/tools';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';

/** Where a web app is connected, tested and disconnected. It stays open while a request is running. */
export function ConnectDrawer({item, reload, children}: {item: Integration; reload: () => void; children: ReactElement}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent title={(item.connected ? 'Manage ' : 'Connect ') + item.name} closeDisabled={busy}
        description="The key is shared by your whole organization.">
        <div className="space-y-5">
          {!item.verified && <WebSetup selected={item.id} />}
          <ConnectionEditor item={item} reload={reload} close={() => setOpen(false)} onBusy={setBusy} inDrawer />
        </div>
      </SheetContent>
    </Sheet>
  );
}
