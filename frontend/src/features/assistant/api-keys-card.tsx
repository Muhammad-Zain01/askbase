import {useState, type FormEvent} from 'react';
import {KeyRound, Plus, Trash2} from 'lucide-react';
import {Link} from 'react-router';
import {DOCS_PATH} from '@/app/routes';
import {useOrgId} from '@/features/organizations/organization-context';
import {createApiKey, deleteApiKey, errorMessage, listApiKeys, MAX_KEY_NAME, type ApiKey, type CreatedApiKey} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle} from '@/ui/dialog';
import {Field, Input} from '@/ui/input';
import {toast} from '@/ui/toast';
import {CopyField} from './copy-field';

/** Keys for the response endpoint. A new key is shown once, in a dialog; after that only its first characters are known. */
export function ApiKeysCard() {
  const orgId = useOrgId();
  const keys = useResource('api-keys', (signal) => listApiKeys(orgId, signal));
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const [deleting, setDeleting] = useState<ApiKey | null>(null);
  const list = keys.data ?? [];

  return (
    <Card>
      <CardHeader
        title="API keys"
        description={
          <>
            Let your own servers ask the assistant questions. See{' '}
            <Link to={`${DOCS_PATH}/api`} target="_blank" rel="noopener" className="font-medium text-primary underline-offset-4 hover:underline">
              Developer API
            </Link>
            .
          </>
        }
        actions={
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus aria-hidden />
            New key
          </Button>
        }
      />
      <CardContent className="space-y-3">
        {keys.error ? (
          <Alert tone="danger" title="Could not load keys" action={<Button variant="outline" size="sm" onClick={keys.reload}>Try again</Button>}>
            {keys.error}
          </Alert>
        ) : null}
        {!keys.loading && !keys.error && list.length === 0 ? <p className="text-sm text-muted">No keys yet.</p> : null}
        {list.length > 0 ? (
          <ul className="divide-y divide-border rounded-md border border-border">
            {list.map((key) => (
              <li key={key.id} className="flex items-center gap-3 px-3 py-2.5">
                <KeyRound className="size-4 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{key.name}</p>
                  <p className="text-xs text-muted">
                    <span className="font-mono">{key.prefix}…</span> · created {formatDateTime(key.createdAt)}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setDeleting(key)} aria-label={`Delete key ${key.name}`}>
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>

      <NewKeyDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreate={async (name) => {
          const key = await createApiKey(orgId, name);
          setCreating(false);
          setCreated(key);
          keys.reload();
        }}
      />
      <Dialog open={created !== null} onOpenChange={(open) => (open ? undefined : setCreated(null))}>
        {created ? (
          <DialogContent>
            <DialogTitle>Copy your key now</DialogTitle>
            <DialogDescription>This is the only time the key is shown. Store it somewhere safe; if you lose it, delete it and make a new one.</DialogDescription>
            <div className="mt-4">
              <CopyField label={created.name} value={created.key} />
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
          toast.success('Key deleted');
          keys.reload();
        }}
      />
    </Card>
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
          <DialogDescription>Name it after what will use it, so you know which one to delete later.</DialogDescription>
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
          <DialogTitle>Delete {apiKey.name}?</DialogTitle>
          <DialogDescription>Anything using this key stops working straight away. This cannot be undone.</DialogDescription>
          {error ? <Alert tone="danger" className="mt-4">{error}</Alert> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="destructive" loading={busy} onClick={() => void confirm()}>
              Delete key
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
