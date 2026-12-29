import {useState} from 'react';
import {useOrganizations, useOrgId} from '@/features/organizations/organization-context';
import {listKeys, type KeyEntry} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Sheet, SheetContent} from '@/ui/sheet';
import {NewAgentKey} from './agent-key';
import {ConnectSteps} from './connect-agent';
import {KeyDetails} from './key-details';
import {RevokeKey} from './key-dialogs';
import {KeysPanel} from './keys-panel';

/** The keys agents work in this organization with. How to connect one opens beside them. */
export function McpAccess() {
  const orgId = useOrgId();
  const isOwner = useOrganizations().current.role === 'owner';
  const keys = useResource('api-keys', (signal) => listKeys(orgId, signal));
  const [connecting, setConnecting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<KeyEntry | null>(null);
  const [opened, setOpened] = useState<KeyEntry | null>(null);

  return (
    <>
      <KeysPanel kind="workspace" keys={keys.data} error={keys.error} ownerOnly={!isOwner} onRetry={keys.reload}
        onCreate={() => setCreating(true)} onRevoke={setRevoking} onOpen={setOpened} onConnect={() => setConnecting(true)} />
      {connecting && (
        <Sheet open onOpenChange={(open) => { if (!open) setConnecting(false); }}>
          <SheetContent title="How to connect" description="Create a key, then add AskBase to your agent." bodyClassName="space-y-4"><ConnectSteps /></SheetContent>
        </Sheet>
      )}
      {opened && <KeyDetails apiKey={opened} onClose={() => setOpened(null)} />}
      {creating && <NewAgentKey onCreated={keys.reload} onClose={() => setCreating(false)} />}
      {revoking && <RevokeKey apiKey={revoking} channelId={null} onRevoked={keys.reload} onClose={() => setRevoking(null)} />}
    </>
  );
}
