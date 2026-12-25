import {useState} from 'react';
import {KeyRound, Plus} from 'lucide-react';
import {useOrgId} from '@/features/organizations/organization-context';
import {listKeys, type KeyEntry} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Tile, TileHeader, TileTable} from '@/ui/tile';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {NewKey, RevokeKey} from './key-dialogs';
import {KeysTable} from './keys-table';

/** Every API key of the organization, what each can reach and when it was last used. */
export function ApiKeys() {
  const orgId = useOrgId();
  const keys = useResource('api-keys', (signal) => listKeys(orgId, signal));
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<KeyEntry | null>(null);

  return (
    <>
      <KeysPanel keys={keys.data} error={keys.error} onRetry={keys.reload} onCreate={() => setCreating(true)} onRevoke={setRevoking} />
      {creating && <NewKey onCreated={keys.reload} onClose={() => setCreating(false)} />}
      {revoking && <RevokeKey apiKey={revoking} channelId={revoking.access.channelId} onRevoked={keys.reload} onClose={() => setRevoking(null)} />}
    </>
  );
}

export function KeysPanel({keys, error, onRetry, onCreate, onRevoke}: {
  keys?: KeyEntry[]; error?: string; onRetry: () => void; onCreate: () => void; onRevoke: (key: KeyEntry) => void;
}) {
  const [view, setView] = useState<'active' | 'revoked'>('active');
  if (!keys) {
    return error
      ? <Alert tone="danger" title="Could not load API keys" action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>{error}</Alert>
      : <Skeleton role="status" aria-label="Loading API keys" className="h-56 rounded-xl" />;
  }
  const active = keys.filter((key) => !key.revokedAt);
  const revoked = keys.filter((key) => key.revokedAt);
  const shown = view === 'revoked' && revoked.length > 0 ? 'revoked' : 'active';
  return (
    <div className="space-y-3">
      {error ? <Alert tone="danger" action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>{error}</Alert> : null}
      <Tile>
        <TileHeader
          title="API keys"
          info="A key lets an app or server ask one channel. It opens nothing else in AskBase. To replace one, create a new key, switch your app to it, then revoke the old one."
          actions={
            <>
              {revoked.length > 0 && <Segmented size="sm" aria-label="Show keys" value={shown} onValueChange={setView}
                options={[{value: 'active', label: 'Active'}, {value: 'revoked', label: 'Revoked'}]} />}
              <Button size="sm" onClick={onCreate}><Plus aria-hidden />New key</Button>
            </>
          }
        />
        {shown === 'revoked' ? <TileTable><KeysTable keys={revoked} /></TileTable> : active.length > 0 ? <TileTable><KeysTable keys={active} onRevoke={onRevoke} /></TileTable> : (
          <EmptyState icon={<KeyRound aria-hidden />} title="No API keys" description="Create a key to connect an app or server to one of your channels." />
        )}
      </Tile>
    </div>
  );
}
