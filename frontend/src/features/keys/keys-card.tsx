import {useState} from 'react';
import {Plus} from 'lucide-react';
import type {ApiKey} from '@/lib/api';
import {Button} from '@/ui/button';
import {Card, CardHeader} from '@/ui/card';
import {NewKey, RevokeKey} from './key-dialogs';
import {KeysTable} from './keys-table';

/** One channel's working keys, on its own page. `onChanged` asks the page to reload its channel. */
export function KeysCard({channelId, keys, onChanged}: {channelId: string; keys: ApiKey[]; onChanged: () => void}) {
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  return (
    <>
      <Card>
        <section aria-label="API keys">
          <CardHeader
            title="API keys"
            description="Removing this channel revokes its keys."
            actions={<Button size="sm" variant="outline" onClick={() => setCreating(true)}><Plus aria-hidden />New key</Button>}
          />
          {keys.length === 0 ? <p className="p-(--pad) text-sm text-muted">No keys yet.</p> : <KeysTable keys={keys} onRevoke={setRevoking} />}
        </section>
      </Card>
      {creating && <NewKey channelId={channelId} onCreated={onChanged} onClose={() => setCreating(false)} />}
      {revoking && <RevokeKey apiKey={revoking} channelId={channelId} onRevoked={onChanged} onClose={() => setRevoking(null)} />}
    </>
  );
}
