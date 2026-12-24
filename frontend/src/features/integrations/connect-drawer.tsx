import {useState, type ReactElement} from 'react';
import {ConnectionEditor} from '@/features/settings/connection-editor';
import {WebSetup} from '@/features/tools/web-setup';
import type {ToolCatalog} from '@/lib/api/tools';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {AppConnection} from './app-connection';
import {appConnector, appStatus, type App} from './apps';

/** The connection of any app: the address and key of one that brings its own tools, or the key and websites of a web app. */
export function ConnectApp({app, catalog, reload, close, onBusy}: {
  app: App;
  catalog: ToolCatalog;
  reload: () => void;
  close: () => void;
  onBusy: (busy: boolean) => void;
}) {
  if (app.ownTools) return <AppConnection app={app} item={appConnector(catalog, app)} reload={reload} close={close} onBusy={onBusy} />;
  const item = catalog.integrations.find(({id}) => id === app.id);
  if (!item) return null;
  return (
    <div className="space-y-5">
      {!item.verified && <WebSetup selected={item.id} />}
      <ConnectionEditor key={item.id} item={item} reload={reload} close={close} onBusy={onBusy} />
    </div>
  );
}

/** Where an app is connected, tested and disconnected. It stays open while a request is running. */
export function ConnectDrawer({app, catalog, reload, children}: {app: App; catalog: ToolCatalog; reload: () => void; children: ReactElement}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <SheetTrigger asChild>{children}</SheetTrigger>
      <SheetContent title={(appStatus(catalog, app) ? 'Manage ' : 'Connect ') + app.name} closeDisabled={busy}
        description="The key is shared by your whole organization.">
        <ConnectApp app={app} catalog={catalog} reload={reload} close={() => setOpen(false)} onBusy={setBusy} />
      </SheetContent>
    </Sheet>
  );
}
