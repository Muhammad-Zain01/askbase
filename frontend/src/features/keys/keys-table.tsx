import {Ellipsis, Trash2} from 'lucide-react';
import {Link} from 'react-router';
import {channelPath} from '@/features/channels/channel-path';
import type {ApiKey, KeyEntry, KeyPerson} from '@/lib/api';
import {cn} from '@/lib/cn';
import {formatDate, formatDateTime, formatRelative} from '@/lib/format';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {coversRow, Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {accessLabel} from './permissions';

type AgentAccess = Extract<KeyEntry['access'], {kind: 'workspace'}>;

function Person({person}: {person: KeyPerson | null}) {
  if (!person) return <span className="text-xs text-muted">Not recorded</span>;
  return (
    <span className="block text-xs text-muted [overflow-wrap:anywhere]">
      {person.email}{person.member ? null : <span className="block">No longer in this organization</span>}
    </span>
  );
}

export function When({at, by}: {at: string; by: KeyPerson | null}) {
  return <><time dateTime={at} className="block whitespace-nowrap">{formatDateTime(at)}</time><Person person={by} /></>;
}

function Access({access}: {access: KeyEntry['access']}) {
  if (access.kind === 'channel') return <Link className="text-link" to={channelPath(access.channelId)}>{access.channelName}</Link>;
  return accessLabel(access.permissions);
}

export function LastUsed({at}: {at: string | null}) {
  return at ? <time dateTime={at} title={formatDateTime(at)}>{formatRelative(at)}</time> : 'Never';
}

export function Expires({access}: {access: AgentAccess}) {
  if (access.status === 'expired') return <Badge tone="danger" dot>Expired</Badge>;
  return (
    <>
      {access.expiresAt ? <time dateTime={access.expiresAt} className="block whitespace-nowrap">{formatDate(access.expiresAt)}</time> : 'Never'}
      {access.status === 'stopped' && <span className="block text-xs text-warning">Stopped. Its creator is not an owner or admin.</span>}
    </>
  );
}

/** Keys of one kind as rows. A channel's own list leaves out `access`; revoked keys show who revoked them. `onOpen`
 * makes a row open its key, also after the key is revoked. */
export function KeysTable<K extends ApiKey | KeyEntry>({label = 'API keys', keys, onRevoke, onOpen}: {label?: string; keys: K[]; onRevoke?: (key: K) => void; onOpen?: (key: K) => void}) {
  const first = keys[0];
  const access = first && 'access' in first ? first.access.kind : null;
  const expires = access === 'workspace' && Boolean(onRevoke);
  return (
    <Table stack aria-label={label}>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          {access && <TableHeaderCell>{access === 'channel' ? 'Channel' : 'Permissions'}</TableHeaderCell>}
          {expires && <TableHeaderCell>Expires</TableHeaderCell>}
          <TableHeaderCell>Last used</TableHeaderCell>
          <TableHeaderCell>Created</TableHeaderCell>
          {!onRevoke && <TableHeaderCell>Revoked</TableHeaderCell>}
          {onRevoke && <TableHeaderCell className="w-12"><span className="sr-only">Actions</span></TableHeaderCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {keys.map((key) => (
          <TableRow key={key.id} opens={Boolean(onOpen)} className="relative">
            <TableCell className="font-medium [overflow-wrap:anywhere]">
              {onOpen ? <button type="button" onClick={() => onOpen(key)} className={cn(coversRow, 'cursor-pointer text-left font-medium')}>{key.name}</button> : <span className="block">{key.name}</span>}
              <span className="block font-mono text-2xs font-normal text-muted">{key.prefix}…</span>
            </TableCell>
            {'access' in key && <TableCell><Access access={key.access} /></TableCell>}
            {expires && 'access' in key && key.access.kind === 'workspace' && <TableCell data-label="Expires" className="text-muted"><Expires access={key.access} /></TableCell>}
            <TableCell data-label="Last used" className="whitespace-nowrap text-muted"><LastUsed at={key.lastUsedAt} /></TableCell>
            <TableCell data-label="Created" className="text-muted"><When at={key.createdAt} by={key.createdBy} /></TableCell>
            {!onRevoke && <TableCell data-label="Revoked" className="text-muted">{'revokedAt' in key && key.revokedAt ? <When at={key.revokedAt} by={key.revokedBy} /> : null}</TableCell>}
            {onRevoke && (
              <TableCell className="text-right">
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="relative" aria-label={`Actions for key ${key.name}`}><Ellipsis aria-hidden /></Button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem tone="danger" onSelect={() => onRevoke(key)}><Trash2 aria-hidden />Revoke key</MenuItem>
                  </MenuContent>
                </Menu>
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
