import {Ellipsis, Trash2} from 'lucide-react';
import {Link} from 'react-router';
import {channelPath} from '@/features/channels/channel-path';
import type {ApiKey, KeyEntry, KeyPerson} from '@/lib/api';
import {formatDateTime, formatRelative} from '@/lib/format';
import {Button} from '@/ui/button';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';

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

/** Keys as rows. A channel's own list leaves out `access`; revoked keys show who revoked them and offer nothing. */
export function KeysTable<K extends ApiKey | KeyEntry>({keys, onRevoke}: {keys: K[]; onRevoke?: (key: K) => void}) {
  const withAccess = keys.some((key) => 'access' in key);
  return (
    <Table stack aria-label="API keys">
      <TableHead>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>Key</TableHeaderCell>
          {withAccess && <TableHeaderCell>Channel</TableHeaderCell>}
          <TableHeaderCell>Last used</TableHeaderCell>
          <TableHeaderCell>Created</TableHeaderCell>
          {onRevoke ? <TableHeaderCell className="w-12"><span className="sr-only">Actions</span></TableHeaderCell> : <TableHeaderCell>Revoked</TableHeaderCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {keys.map((key) => (
          <TableRow key={key.id}>
            <TableCell className="font-medium [overflow-wrap:anywhere]">{key.name}</TableCell>
            <TableCell className="font-mono text-xs text-muted">{key.prefix}…</TableCell>
            {'access' in key && <TableCell><Link className="text-link" to={channelPath(key.access.channelId)}>{key.access.channelName}</Link></TableCell>}
            <TableCell data-label="Last used" className="whitespace-nowrap text-muted">{key.lastUsedAt ? <time dateTime={key.lastUsedAt} title={formatDateTime(key.lastUsedAt)}>{formatRelative(key.lastUsedAt)}</time> : 'Never'}</TableCell>
            <TableCell data-label="Created" className="text-muted"><When at={key.createdAt} by={key.createdBy} /></TableCell>
            {onRevoke ? (
              <TableCell className="text-right">
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for key ${key.name}`}><Ellipsis aria-hidden /></Button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem tone="danger" onSelect={() => onRevoke(key)}><Trash2 aria-hidden />Revoke key</MenuItem>
                  </MenuContent>
                </Menu>
              </TableCell>
            ) : <TableCell data-label="Revoked" className="text-muted">{'revokedAt' in key && key.revokedAt ? <When at={key.revokedAt} by={key.revokedBy} /> : null}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
