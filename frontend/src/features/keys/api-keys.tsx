import {useState} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {listKeys, type KeyEntry} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {NewKey, RevokeKey} from './key-dialogs';
import {KeysPanel} from './keys-panel';

/** Every key an app uses to ask one channel, and when it was last used. */
export function ApiKeys() {
  const orgId = useOrgId();
  const keys = useResource('api-keys', (signal) => listKeys(orgId, signal));
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<KeyEntry | null>(null);

  return (
    <>
      <KeysPanel kind="channel" keys={keys.data} error={keys.error} onRetry={keys.reload} onCreate={() => setCreating(true)} onRevoke={setRevoking} />
      {creating && <NewKey onCreated={keys.reload} onClose={() => setCreating(false)} />}
      {revoking?.access.kind === 'channel' && (
        <RevokeKey apiKey={revoking} channelId={revoking.access.channelId} onRevoked={keys.reload} onClose={() => setRevoking(null)} />
      )}
    </>
  );
}
