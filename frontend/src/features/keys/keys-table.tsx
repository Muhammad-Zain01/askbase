import {Ellipsis, History, Trash2} from 'lucide-react';
import {Link} from 'react-router';
import {channelPath} from '@/features/channels/channel-path';
import type {ApiKey, KeyEntry, KeyPerson} from '@/lib/api';
import {formatDate, formatDateTime, formatRelative} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {PERMISSION_LABELS} from './permissions';

function Person({person}: {person: KeyPerson | null}) {
  if (!person) return <span className="text-xs text-muted">Not recorded</span>;
  return (
    <span className="block text-xs text-muted [overflow-wrap:anywhere]">
      {person.email}{person.member ? null : <span className="block">No longer in this organization</span>}
    </span>
  );
}

function When({at, by}: {at: string; by: KeyPerson | null}) {
  return <><time dateTime={at} className="block whitespace-nowrap">{formatDateTime(at)}</time><Person person={by} /></>;
}

function Access({access}: {access: KeyEntry['access']}) {
  if (access.kind === 'channel') return <Link className="text-link" to={channelPath(access.channelId)}>{access.channelName}</Link>;
  return (
    <>
      Workspace
      <span className="block text-2xs text-muted">{access.permissions.map((name) => PERMISSION_LABELS[name].label).join(', ')}</span>
    </>
  );
}

function Expires({access}: {access: KeyEntry['access']}) {
  if (access.kind === 'channel') return 'No expiry';
  if (access.status === 'expired') return <Badge tone="danger" dot>Expired</Badge>;
  return (
    <>
      <time dateTime={access.expiresAt} className="block whitespace-nowrap">{formatDate(access.expiresAt)}</time>
      {access.status === 'stopped' && <span className="block text-xs text-warning">Stopped. Its creator is not an owner or admin.</span>}
    </>
  );
}

/** Keys as rows. A channel's own list leaves out `access`; revoked keys show who revoked them. `onChanges`
 * opens what an agent did with its key, which stays on record after the key is revoked. */
export function KeysTable<K extends ApiKey | KeyEntry>({keys, onRevoke, onChanges}: {keys: K[]; onRevoke?: (key: K) => void; onChanges?: (key: K) => void}) {
  const withAccess = keys.some((key) => 'access' in key);
  const isAgents = (key: K) => 'access' in key && key.access.kind === 'workspace';
  const withMenu = Boolean(onRevoke) || keys.some(isAgents);
  return (
    <Table stack aria-label="API keys">
      <TableHead>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>Key</TableHeaderCell>
          {withAccess && <TableHeaderCell>Access</TableHeaderCell>}
          {withAccess && onRevoke && <TableHeaderCell>Expires</TableHeaderCell>}
          <TableHeaderCell>Last used</TableHeaderCell>
          <TableHeaderCell>Created</TableHeaderCell>
          {!onRevoke && <TableHeaderCell>Revoked</TableHeaderCell>}
          {withMenu && <TableHeaderCell className="w-12"><span className="sr-only">Actions</span></TableHeaderCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {keys.map((key) => (
          <TableRow key={key.id}>
            <TableCell className="font-medium [overflow-wrap:anywhere]">{key.name}</TableCell>
            <TableCell className="font-mono text-xs text-muted">{key.prefix}…</TableCell>
            {'access' in key && <TableCell><Access access={key.access} /></TableCell>}
            {'access' in key && onRevoke && <TableCell data-label="Expires" className="text-muted"><Expires access={key.access} /></TableCell>}
            <TableCell data-label="Last used" className="whitespace-nowrap text-muted">{key.lastUsedAt ? <time dateTime={key.lastUsedAt} title={formatDateTime(key.lastUsedAt)}>{formatRelative(key.lastUsedAt)}</time> : 'Never'}</TableCell>
            <TableCell data-label="Created" className="text-muted"><When at={key.createdAt} by={key.createdBy} /></TableCell>
            {!onRevoke && <TableCell data-label="Revoked" className="text-muted">{'revokedAt' in key && key.revokedAt ? <When at={key.revokedAt} by={key.revokedBy} /> : null}</TableCell>}
            {withMenu && (
              <TableCell className="text-right">
                {(onRevoke || isAgents(key)) && <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for key ${key.name}`}><Ellipsis aria-hidden /></Button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    {onChanges && isAgents(key) && <MenuItem onSelect={() => onChanges(key)}><History aria-hidden />View changes</MenuItem>}
                    {onRevoke && <MenuItem tone="danger" onSelect={() => onRevoke(key)}><Trash2 aria-hidden />Revoke key</MenuItem>}
                  </MenuContent>
                </Menu>}
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
