import {Ellipsis, Trash2, Unplug} from 'lucide-react';
import {useState, type ReactNode} from 'react';
import {disconnectText, type App} from '@/features/integrations/apps';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage} from '@/lib/api';
import {disconnect, removeConnector, type Connector} from '@/lib/api/tools';
import {Button} from '@/ui/button';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {toast} from '@/ui/toast';

/** Asks, then removes one connection. It stays open with the reason when the server refuses. */
function RemoveSheet({title, description, action, remove, onRemoved, onClose, children}: {
  title: string;
  description: string;
  action: string;
  remove: () => Promise<unknown>;
  onRemoved: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await remove();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
      return;
    }
    onClose();
    onRemoved();
  }
  return (
    <ConfirmSheet title={title} description={description} action={action} busy={busy} error={error} onClose={onClose} onConfirm={() => void confirm()}>
      {children}
    </ConfirmSheet>
  );
}

/** Asks before a Custom API, its operations and its saved secrets are removed. */
export function RemoveCustomApi({item, onRemoved, onClose}: {item: Connector; onRemoved: () => void; onClose: () => void}) {
  const org = useOrgId();
  return (
    <RemoveSheet title={`Remove ${item.name}?`} description="This removes the tool and its saved secrets. Draft chat and saved versions stop using it." action="Remove"
      remove={() => removeConnector(org, item.id)} onClose={onClose}
      onRemoved={() => { toast.success(`${item.name} removed`); onRemoved(); }} />
  );
}

/** Asks before a connected app and its key are removed. `connector` is set for an app that brings its own tools. */
function DisconnectApp({app, connector, onRemoved, onClose}: {app: App; connector?: Connector; onRemoved: () => void; onClose: () => void}) {
  const org = useOrgId();
  return (
    <RemoveSheet title={`Disconnect ${app.name}?`} description={disconnectText(app)} action="Disconnect"
      remove={() => connector ? removeConnector(org, connector.id) : disconnect(org, app.id)} onClose={onClose}
      onRemoved={() => { toast.success(`${app.name} disconnected`); onRemoved(); }} />
  );
}

/** The menu of a card on the Tools page, for what an admin added: a Custom API, or a connected app. */
export function ToolMenu({disabled, reload, ...target}: {disabled: boolean; reload: () => void} & ({item: Connector} | {app: App; connector?: Connector})) {
  const [asking, setAsking] = useState(false);
  const close = () => setAsking(false);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" disabled={disabled} aria-label={`Actions for ${'item' in target ? target.item.name : target.app.name}`}><Ellipsis aria-hidden /></Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem tone="danger" onSelect={() => setAsking(true)}>
            {'item' in target ? <><Trash2 aria-hidden /> Remove tool</> : <><Unplug aria-hidden /> Disconnect</>}
          </MenuItem>
        </MenuContent>
      </Menu>
      {asking && ('item' in target
        ? <RemoveCustomApi item={target.item} onRemoved={reload} onClose={close} />
        : <DisconnectApp {...target} onRemoved={reload} onClose={close} />)}
    </>
  );
}
