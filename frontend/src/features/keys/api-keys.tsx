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
import {ChooseKey, NewAgentKey} from './agent-key';
import {KeyChanges} from './key-changes';
import {NewKey, RevokeKey} from './key-dialogs';
import {KeysTable} from './keys-table';

/** Every API key of the organization, what each can reach and when it was last used. */
export function ApiKeys() {
  const orgId = useOrgId();
  const keys = useResource('api-keys', (signal) => listKeys(orgId, signal));
  const [creating, setCreating] = useState<'choose' | 'app' | 'agent' | null>(null);
  const close = () => setCreating(null);
  const [revoking, setRevoking] = useState<KeyEntry | null>(null);
  const [viewing, setViewing] = useState<KeyEntry | null>(null);

  return (
    <>
      <KeysPanel keys={keys.data} error={keys.error} onRetry={keys.reload} onCreate={() => setCreating('choose')} onRevoke={setRevoking} onChanges={setViewing} />
      {viewing && <KeyChanges apiKey={viewing} onClose={() => setViewing(null)} />}
      {creating === 'choose' && <ChooseKey onChoose={setCreating} onClose={close} />}
      {creating === 'app' && <NewKey onCreated={keys.reload} onClose={close} />}
      {creating === 'agent' && <NewAgentKey onCreated={keys.reload} onClose={close} />}
      {revoking && <RevokeKey apiKey={revoking} channelId={revoking.access.kind === 'channel' ? revoking.access.channelId : null} onRevoked={keys.reload} onClose={() => setRevoking(null)} />}
    </>
  );
}

export function KeysPanel({keys, error, onRetry, onCreate, onRevoke, onChanges}: {
  keys?: KeyEntry[]; error?: string; onRetry: () => void; onCreate: () => void; onRevoke: (key: KeyEntry) => void; onChanges: (key: KeyEntry) => void;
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
          info="A key lets an app ask one channel, or an agent such as Claude Code work in this organization with the permissions you choose. To replace one, create a new key, switch to it, then revoke the old one."
          actions={
            <>
              {revoked.length > 0 && <Segmented size="sm" aria-label="Show keys" value={shown} onValueChange={setView}
                options={[{value: 'active', label: 'Active'}, {value: 'revoked', label: 'Revoked'}]} />}
              <Button size="sm" onClick={() => { setView('active'); onCreate(); }}><Plus aria-hidden />New key</Button>
            </>
          }
        />
        {shown === 'revoked' ? <TileTable><KeysTable keys={revoked} onChanges={onChanges} /></TileTable> : active.length > 0 ? <TileTable><KeysTable keys={active} onRevoke={onRevoke} onChanges={onChanges} /></TileTable> : (
          <EmptyState icon={<KeyRound aria-hidden />} title="No API keys" description="Create a key to connect an app to one of your channels, or an agent to this organization." />
        )}
      </Tile>
    </div>
  );
}
