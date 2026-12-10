import {useAuth} from '@/features/auth/auth-context';
import {useOrganizations} from '@/features/organizations/organization-context';
import {AddMemberDrawer} from '@/features/team/add-member-drawer';
import {MembersTable} from '@/features/team/members-table';
import {useTeam} from '@/features/team/use-team';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Skeleton} from '@/ui/skeleton';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';

export function TeamPage() {
  const {user} = useAuth();
  const {role} = useOrganizations().current;
  const members = useTeam();
  return (
    <ScrollPage>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <PageHeader title="Team" />
          {role !== 'member' ? <AddMemberDrawer onAdded={members.reload} /> : null}
        </div>
        {members.error ? <Alert tone="danger" title="Could not load the team" action={<Button variant="outline" size="sm" onClick={members.reload}>Try again</Button>}>{members.error}</Alert> : null}
        {members.data ? <MembersTable members={members.data} me={user.id} myRole={role} onChanged={members.reload} /> : members.error ? null : <Skeleton className="h-40 rounded-lg" />}
      </div>
    </ScrollPage>
  );
}
