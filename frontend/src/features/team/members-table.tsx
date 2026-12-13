import {useState} from 'react';
import {changeRole, errorMessage, removeMember, type Member, type Role} from '@/lib/api';
import {useOrgId} from '@/features/organizations/organization-context';
import {formatRelative} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Avatar} from '@/ui/avatar';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Select} from '@/ui/select';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {toast} from '@/ui/toast';
import {canManage, ROLE_LABEL} from './team-labels';

/** The people in the organization. Whoever may manage a person can change their role or remove them; anyone can leave. */
export function MembersTable({members, me, myRole, onChanged}: {members: Member[]; me: string; myRole: Role; onChanged: () => void}) {
  const orgId = useOrgId();
  const [error, setError] = useState<string | null>(null);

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
      <div className="rounded-lg border border-border bg-surface">
        <Table stack>
          <TableHead>
            <tr>
              <TableHeaderCell>Person</TableHeaderCell>
              <TableHeaderCell>Role</TableHeaderCell>
              <TableHeaderCell className="hidden sm:table-cell">Joined</TableHeaderCell>
              <TableHeaderCell className="w-24" aria-label="Actions" />
            </tr>
          </TableHead>
          <TableBody>
            {members.map((member) => {
              const manageable = !member.isFounder && canManage(myRole, member.role);
              const mine = member.userId === me;
              return (
                <TableRow key={member.userId}>
                  <TableCell className="min-w-48">
                    <div className="flex items-center gap-3">
                      <Avatar name={member.name} />
                      <div className="min-w-0 wrap-anywhere">
                        <p className="font-medium">{member.name}{mine ? <Badge className="ml-2">You</Badge> : null}</p>
                        <p className="text-xs text-muted">{member.email}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="w-40">
                    {manageable ? (
                      <Select
                        aria-label={`Role of ${member.name}`}
                        value={member.role}
                        onValueChange={(role) => void run(() => changeRole(orgId, member.userId, role as Role), `${member.name} is now ${ROLE_LABEL[role as Role].toLowerCase()}`)}
                        options={(myRole === 'owner' ? (['owner', 'admin', 'member'] as const) : (['admin', 'member'] as const)).map((value) => ({value, label: ROLE_LABEL[value]}))}
                      />
                    ) : ROLE_LABEL[member.role]}
                  </TableCell>
                  <TableCell className="hidden text-muted sm:table-cell">{formatRelative(member.joinedAt)}</TableCell>
                  <TableCell>
                    {!member.isFounder && (manageable || mine) ? (
                      <Button variant="ghost" size="sm" onClick={() => void run(() => removeMember(orgId, member.userId), mine ? 'You left the organization' : `${member.name} was removed`)}>
                        {mine ? 'Leave' : 'Remove'}
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
