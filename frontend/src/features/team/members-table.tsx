import {useState} from 'react';
import {Ellipsis, UserMinus} from 'lucide-react';
import {changeRole, errorMessage, type Member, type Role} from '@/lib/api';
import {useOrgId} from '@/features/organizations/organization-context';
import {formatRelative} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Avatar} from '@/ui/avatar';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tile, TileHeader, TileTable} from '@/ui/tile';
import {Menu, MenuContent, MenuItem, MenuTrigger} from '@/ui/menu';
import {Select} from '@/ui/select';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
import {RemoveMember} from './remove-member';
import {canManage, ROLE_LABEL} from './team-labels';

/** The people in the organization. Whoever may manage a person can change their role or remove them; anyone can leave. */
export function MembersTable({members, me, myRole, onChanged}: {members: Member[]; me: string; myRole: Role; onChanged: () => void}) {
  const orgId = useOrgId();
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);

  async function run(action: () => Promise<void>, done: string) {
    setError(null);
    try {
      await action();
      toast.success(done);
      onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }

  return (
    <div className="space-y-3">
      {error ? <Alert tone="danger" action={<Button variant="ghost" size="xs" onClick={() => setError(null)}>Dismiss</Button>}>{error}</Alert> : null}
      <Tile>
        <TileHeader title="Members" count={members.length} />
        <TileTable><Table stack>
          <TableHead>
            <tr>
              <TableHeaderCell>Person</TableHeaderCell>
              <TableHeaderCell>Role</TableHeaderCell>
              <TableHeaderCell className="hidden sm:table-cell">Joined</TableHeaderCell>
              <TableHeaderCell className="w-12" aria-label="Actions" />
            </tr>
          </TableHead>
          <TableBody>
            {members.map((member) => {
              const manageable = !member.isFounder && canManage(myRole, member.role);
              const mine = member.userId === me;
              const removable = !member.isFounder && (manageable || mine);
              return (
                <TableRow key={member.userId}>
                  <TableCell className="min-w-48">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={member.name} size="md" />
                      <div className="min-w-0">
                        <span className="flex min-w-0 items-center gap-2"><span className="truncate font-medium">{member.name}</span>{mine ? <Badge>You</Badge> : null}</span>
                        <span className="block truncate text-2xs text-muted">{member.email}</span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="w-40">
                    {manageable ? (
                      <Select
                        pill
                        className="min-w-30"
                        aria-label={`Role of ${member.name}`}
                        value={member.role}
                        onValueChange={(role) => void run(() => changeRole(orgId, member.userId, role as Role), `${member.name} is now ${ROLE_LABEL[role as Role].toLowerCase()}`)}
                        options={(myRole === 'owner' ? (['owner', 'admin', 'member'] as const) : (['admin', 'member'] as const)).map((value) => ({value, label: ROLE_LABEL[value]}))}
                      />
                    ) : <Badge tone={member.role === 'member' ? 'neutral' : 'outline'}>{ROLE_LABEL[member.role]}</Badge>}
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-muted sm:table-cell">{formatRelative(member.joinedAt)}</TableCell>
                  <TableCell className="text-right">
                    {removable ? (
                      <Menu>
                        <MenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${member.name}`}><Ellipsis aria-hidden /></Button>
                        </MenuTrigger>
                        <MenuContent align="end">
                          <MenuItem tone="danger" onSelect={() => setRemoving(member)}>
                            <UserMinus aria-hidden />{mine ? 'Leave organization' : 'Remove from organization'}
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table></TileTable>
      </Tile>
      {removing && <RemoveMember member={removing} mine={removing.userId === me} isAdmin={myRole !== 'member'} onRemoved={onChanged} onClose={() => setRemoving(null)} />}
    </div>
  );
}
