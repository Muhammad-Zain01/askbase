import {useState, type ReactNode} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {listKeyChanges, type KeyEntry} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Segmented} from '@/ui/segmented';
import {Sheet, SheetContent} from '@/ui/sheet';
import {ConnectSteps} from './connect-agent';
import {ChangeList} from './key-changes';
import {Expires, LastUsed, When} from './keys-table';
import {PERMISSION_GROUPS, PERMISSION_LABELS} from './permissions';

type Tab = 'connect' | 'details' | 'changes';

/** One MCP key: how to connect with it, what it may do and what it changed. A revoked key connects nothing. */
export function KeyDetails({apiKey, onClose}: {apiKey: KeyEntry; onClose: () => void}) {
  const [tab, setTab] = useState<Tab>(apiKey.revokedAt ? 'details' : 'connect');
  const tabs: {value: Tab; label: string}[] = [{value: 'details', label: 'Details'}, {value: 'changes', label: 'Changes'}];
  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent title={apiKey.name} description={<span className="font-mono">{apiKey.prefix}…</span>} bodyClassName="space-y-4">
        <Segmented aria-label="Show" size="sm" value={tab} onValueChange={setTab} options={apiKey.revokedAt ? tabs : [{value: 'connect', label: 'Connect'}, ...tabs]} />
        {tab === 'connect' && <ConnectSteps lost="Replace YOUR_KEY with this key. If you did not keep it, create a new one: it is shown only once." />}
        {tab === 'details' && <KeyFacts apiKey={apiKey} />}
        {tab === 'changes' && <Changes keyId={apiKey.id} />}
      </SheetContent>
    </Sheet>
  );
}

function Changes({keyId}: {keyId: string}) {
  const orgId = useOrgId();
  const changes = useResource(`key-changes-${keyId}`, (signal) => listKeyChanges(orgId, keyId, signal));
  return <ChangeList changes={changes.data} error={changes.error} onRetry={changes.reload} />;
}

const Fact = ({label, children}: {label: string; children: ReactNode}) => (
  <div><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 text-sm">{children}</dd></div>
);

export function KeyFacts({apiKey}: {apiKey: KeyEntry}) {
  const {access} = apiKey;
  if (access.kind !== 'workspace') return null;
  return (
    <dl className="space-y-4">
      {PERMISSION_GROUPS.map(({title, names}) => (
        <Fact key={title} label={title}>{names.filter((name) => access.permissions.includes(name)).map((name) => PERMISSION_LABELS[name].label).join(', ') || 'Nothing'}</Fact>
      ))}
      {apiKey.revokedAt ? <Fact label="Revoked"><When at={apiKey.revokedAt} by={apiKey.revokedBy} /></Fact> : <Fact label="Expires"><Expires access={access} /></Fact>}
      <Fact label="Last used"><LastUsed at={apiKey.lastUsedAt} /></Fact>
      <Fact label="Created"><When at={apiKey.createdAt} by={apiKey.createdBy} /></Fact>
    </dl>
  );
}
