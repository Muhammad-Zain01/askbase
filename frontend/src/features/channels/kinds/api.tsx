import {useState, type FormEvent} from 'react';
import {Ellipsis, Plus, Trash2} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {createApiKey, deleteApiKey, errorMessage, MAX_KEY_NAME, type ApiChannel, type ApiKey, type CreatedApiKey} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {ConfirmSheet} from '@/ui/confirm-sheet';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Sheet, SheetClose, SheetContent} from '@/ui/sheet';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
import {ChannelPanel} from '../channel-section';
import {CopyField} from '../copy-field';
import {responsesUrl} from '../embed';

/**
 * The response API. Keys arrive with the channel list; a new key is shown once, in a drawer, and after that only its
 * first characters are known. `onKeysChanged` asks the page to reload the list.
 */
export function ApiSections({channel, onKeysChanged}: {channel: ApiChannel; onKeysChanged: () => void}) {
  const orgId = useOrgId();
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [deleting, setDeleting] = useState<ApiKey | null>(null);
  const list = channel.keys;

  return (
    <>
      <ChannelPanel title="Endpoint" description="Ask the assistant questions from your server with the response API or an OpenAI-compatible client.">
        <CopyField label="Endpoint" value={responsesUrl()} hint="Send this channel's key as Authorization: Bearer <key>. A key answers only through its own channel." />
      </ChannelPanel>
      <Card>
        <section aria-label="API keys">
          <CardHeader
            title="API keys"
            description="Removing this channel revokes its keys."
            actions={
              <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
                <Plus aria-hidden />
                New key
              </Button>
            }
          />
          {list.length === 0 ? <p className="p-(--pad) text-sm text-muted">No keys yet.</p> : (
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
          )}
        </section>
      </Card>

      {creating && (
        <NewKeyDialog
          onClose={() => setCreating(false)}
          onCreate={async (name) => {
            const key = await createApiKey(orgId, channel.id, name);
            setCreating(false);
            setCreated(key);
            onKeysChanged();
          }}
        />
      )}
      {created && (
        <Sheet open onOpenChange={open => { if (!open) setCreated(null); }}>
          <SheetContent
            title="Copy your key now"
            description={`Key “${created.name}” was created.`}
            bodyClassName="space-y-4"
            footer={<SheetClose asChild><Button>Done</Button></SheetClose>}
          >
            <Alert tone="warning">This key is shown only once. Store it securely. If you lose it, revoke it and create another.</Alert>
            <CopyField label="Key" value={created.key} />
          </SheetContent>
        </Sheet>
      )}
      <DeleteKeyDialog
        apiKey={deleting}
        onClose={() => setDeleting(null)}
        onDelete={async (key) => {
          await deleteApiKey(orgId, channel.id, key.id);
          toast.success('Key revoked');
          onKeysChanged();
        }}
      />
    </>
  );
}

function NewKeyDialog({onClose, onCreate}: { onClose: () => void; onCreate: (name: string) => Promise<void>}) {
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
    <FormSheet
      title="New API key"
      description="Choose a name that identifies the app or server using this key."
      action="Create key"
      busy={busy}
      disabled={!name.trim()}
      onClose={onClose}
      onSubmit={event => void submit(event)}
    >
      {error && <Alert tone="danger">{error}</Alert>}
      <Field label="Name">{(props) => <Input {...props} autoFocus required maxLength={MAX_KEY_NAME} value={name} disabled={busy} onChange={(event) => setName(event.target.value)} placeholder="Website backend" />}</Field>
    </FormSheet>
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

  return apiKey ? (
    <ConfirmSheet
      title={`Revoke ${apiKey.name}?`}
      description="Anything using this key stops working straight away. This cannot be undone."
      action="Revoke key"
      busy={busy}
      error={error}
      onClose={() => { setError(null); onClose(); }}
      onConfirm={() => void confirm()}
    />
  ) : null;
}
