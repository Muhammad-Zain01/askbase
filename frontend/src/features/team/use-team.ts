import {listMembers} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {useOrgId} from '@/features/organizations/organization-context';

export function useTeam() {
  const orgId = useOrgId();
  return useResource(`members:${orgId}`, (signal) => listMembers(orgId, signal));
}
