import {useOrgId} from '@/features/organizations/organization-context';
import {listChannels} from '@/lib/api/channels';
import {useResource} from '@/lib/use-resource';

/** The organization's channels in one request, with the response API's keys on their row. Only admins may list them, so a member's page passes `enabled` false and sends nothing. */
export function useChannels(enabled = true) {
  const orgId = useOrgId();
  return useResource(enabled ? 'channels' : null, (signal) => listChannels(orgId, signal));
}
