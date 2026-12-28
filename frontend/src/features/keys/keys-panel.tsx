import {useState} from 'react';
import {CircleHelp, KeyRound, Plus} from 'lucide-react';
import type {KeyEntry} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {EmptyState} from '@/ui/empty-state';
import {Segmented} from '@/ui/segmented';
import {Skeleton} from '@/ui/skeleton';
import {Tile, TileHeader, TileTable} from '@/ui/tile';
import {KeysTable} from './keys-table';

const REPLACE = 'To replace one, create a new key, switch to it, then revoke the old one.';
const KINDS = {
  channel: {
    title: 'API keys', empty: 'Create a key to let an app ask one of your channels.',
    info: `A key lets an app or server ask one channel. ${REPLACE} Keys for Claude Code and other agents are under MCP.`,
  },
  workspace: {
    title: 'MCP keys', empty: 'Create a key to connect your agent.',
    info: `A key lets an agent work in this organization with the permissions you choose. ${REPLACE}`,
  },
};

/** The keys of one kind: those for apps under API keys, those for agents under MCP. `ownerOnly` says why the person cannot create one,
 * and `onConnect` offers the steps to use one. */
export function KeysPanel({kind, keys, error, ownerOnly = false, onRetry, onCreate, onRevoke, onOpen, onConnect}: {
  kind: KeyEntry['access']['kind']; keys?: KeyEntry[]; error?: string; ownerOnly?: boolean;
  onRetry: () => void; onCreate: () => void; onRevoke: (key: KeyEntry) => void; onOpen?: (key: KeyEntry) => void; onConnect?: () => void;
}) {
  const {title, empty, info} = KINDS[kind];
  const [view, setView] = useState<'active' | 'revoked'>('active');
  if (!keys) {
    return error
      ? <Alert tone="danger" title={`Could not load ${title}`} action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>{error}</Alert>
      : <Skeleton role="status" aria-label={`Loading ${title}`} className="h-56 rounded-xl" />;
  }
  const mine = keys.filter((key) => key.access.kind === kind);
  const active = mine.filter((key) => !key.revokedAt);
  const revoked = mine.filter((key) => key.revokedAt);
  const shown = view === 'revoked' && revoked.length > 0 ? 'revoked' : 'active';
  return (
    <div className="space-y-3">
      {error ? <Alert tone="danger" action={<Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}>{error}</Alert> : null}
      <Tile>
        <TileHeader
          title={title}
          info={info}
          description={ownerOnly ? 'Only an owner can create one.' : undefined}
          actions={
            <>
              {revoked.length > 0 && (
                <div className="max-sm:order-last">
                  <Segmented size="sm" aria-label="Show keys" value={shown} onValueChange={setView}
                    options={[{value: 'active', label: 'Active'}, {value: 'revoked', label: 'Revoked'}]} />
                </div>
              )}
              {onConnect && <Button variant="outline" size="sm" onClick={onConnect}><CircleHelp aria-hidden />How to connect</Button>}
              <Button size="sm" disabled={ownerOnly} onClick={() => { setView('active'); onCreate(); }}><Plus aria-hidden />New key</Button>
            </>
          }
        />
        {shown === 'revoked' ? <TileTable><KeysTable label={title} keys={revoked} onOpen={onOpen} /></TileTable>
          : active.length > 0 ? <TileTable><KeysTable label={title} keys={active} onRevoke={onRevoke} onOpen={onOpen} /></TileTable>
            : <EmptyState icon={<KeyRound aria-hidden />} title={`No ${title}`} description={empty} />}
      </Tile>
    </div>
  );
}
