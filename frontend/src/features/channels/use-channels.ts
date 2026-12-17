import {useOrgId} from '@/features/organizations/organization-context';
import {listChannels} from '@/lib/api/channels';
import {useResource} from '@/lib/use-resource';

/** The organization's channels in one request, with the response API's keys on their row. */
export function useChannels() {
  const orgId = useOrgId();
  return useResource('channels', (signal) => listChannels(orgId, signal));
}
