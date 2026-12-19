import {useOrgId} from '@/features/organizations/organization-context';
import {listVersions} from '@/lib/api/versions';
import {useResource} from '@/lib/use-resource';

/** The organization's versions, newest first. */
export function useVersions() {
  const orgId = useOrgId();
  return useResource(orgId, (signal) => listVersions(orgId, signal));
}
