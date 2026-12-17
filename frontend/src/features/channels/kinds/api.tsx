import {useState, type FormEvent} from 'react';
import {Ellipsis, Plus, Trash2} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {createApiKey, deleteApiKey, errorMessage, MAX_KEY_NAME, type ApiChannel, type ApiKey, type CreatedApiKey} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';
import {Field, Input} from '@/ui/input';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {SheetClose} from '@/ui/sheet';
import {Table, TableBody, TableCell, TableFrame, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
import {ChannelDrawer} from '../channel-drawer';
import {CopyField} from '../copy-field';
import {responsesUrl} from '../embed';

/**
 * The response API. Keys arrive with the channel list; a new key is shown once, in a dialog, and after that only its
 * first characters are known. `onKeysChanged` asks the page to reload the list.
 */
export function ApiDrawer({channel, onKeysChanged}: {channel: ApiChannel; onKeysChanged: () => void}) {
  const orgId = useOrgId();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [deleting, setDeleting] = useState<ApiKey | null>(null);
  const list = channel.keys;

  return (
    <ChannelDrawer
      title="API"
      description="Ask the assistant questions from your server with the response API or an OpenAI-compatible client."
      channel={channel}
      footer={<SheetClose asChild><Button variant="outline">Close</Button></SheetClose>}
    >
      <div className="space-y-5">
        <CopyField label="Endpoint" value={responsesUrl()} hint="Send your key as Authorization: Bearer <key>." />
        <section aria-label="API keys" className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">API keys</h3>
            <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
              <Plus aria-hidden />
              New key
            </Button>
          </div>
          {list.length === 0 ? <p className="text-sm text-muted">No keys yet.</p> : (
            <TableFrame>
              <Table stack aria-label="API keys">
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Name</TableHeaderCell>
                    <TableHeaderCell>Key</TableHeaderCell>
                    <TableHeaderCell className="hidden sm:table-cell">Created</TableHeaderCell>
                    <TableHeaderCell className="w-12"><span className="sr-only">Actions</span></TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {list.map((key) => (
                    <TableRow key={key.id}>
                      <TableCell className="font-medium">{key.name}</TableCell>
                      <TableCell className="font-mono text-xs text-muted">{key.prefix}…</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-muted sm:table-cell">{formatDateTime(key.createdAt)}</TableCell>
                      <TableCell className="text-right">
                        <Menu>
                          <MenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for key ${key.name}`}><Ellipsis aria-hidden /></Button>
                          </MenuTrigger>
                          <MenuContent align="end">
                            <MenuItem tone="danger" onSelect={() => setDeleting(key)}><Trash2 aria-hidden />Revoke key</MenuItem>
                          </MenuContent>
                        </Menu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableFrame>
          )}
        </section>
      </div>

      <NewKeyDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreate={async (name) => {
          const key = await createApiKey(orgId, name);
          setCreating(false);
          setCreated(key);
          onKeysChanged();
        }}
      />
      <Dialog open={created !== null} onOpenChange={(open) => (open ? undefined : setCreated(null))}>
        {created ? (
          <DialogContent>
            <DialogTitle>Copy your key now</DialogTitle>
            <DialogDescription>Key “{created.name}” was created.</DialogDescription>
            <div className="mt-4 space-y-3">
              <Alert tone="warning">This key is shown only once. Store it securely. If you lose it, revoke it and create another.</Alert>
              <CopyField label="Key" value={created.key} />
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button>Done</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
      <DeleteKeyDialog
        apiKey={deleting}
        onClose={() => setDeleting(null)}
        onDelete={async (key) => {
          await deleteApiKey(orgId, key.id);
          toast.success('Key revoked');
          onKeysChanged();
        }}
      />
    </ChannelDrawer>
  );
}

function NewKeyDialog({open, onClose, onCreate}: {open: boolean; onClose: () => void; onCreate: (name: string) => Promise<void>}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onCreate(name.trim());
      setName('');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next || busy ? undefined : onClose())}>
      <DialogContent>
        <form onSubmit={(event) => void submit(event)}>
          <DialogTitle>New API key</DialogTitle>
          <DialogDescription>Choose a name that identifies the app or server using this key.</DialogDescription>
          <div className="mt-4 space-y-3">
            {error ? <Alert tone="danger">{error}</Alert> : null}
            <Field label="Name">{(props) => <Input {...props} autoFocus required maxLength={MAX_KEY_NAME} value={name} onChange={(event) => setName(event.target.value)} placeholder="Website backend" />}</Field>
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              Create key
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteKeyDialog({apiKey, onClose, onDelete}: {apiKey: ApiKey | null; onClose: () => void; onDelete: (key: ApiKey) => Promise<void>}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (!apiKey) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(apiKey);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={apiKey !== null} onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      {apiKey ? (
        <DialogContent>
          <DialogTitle>Revoke {apiKey.name}?</DialogTitle>
          <DialogDescription>Anything using this key stops working straight away. This cannot be undone.</DialogDescription>
          {error ? <Alert tone="danger" className="mt-4">{error}</Alert> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="destructive" loading={busy} onClick={() => void confirm()}>
              Revoke key
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
