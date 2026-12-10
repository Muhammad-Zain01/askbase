import {useOrgId} from '@/features/organizations/organization-context';
import {listReleases} from '@/lib/api/releases';
import {useResource} from '@/lib/use-resource';

/** The organization's releases, newest first. */
export function useReleases() {
  const orgId = useOrgId();
  return useResource('releases', (signal) => listReleases(orgId, signal));
}
