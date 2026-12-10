import {useOrgId} from '@/features/organizations/organization-context';
import {getSettings} from '@/lib/api';
import {useResource} from '@/lib/use-resource';

export function useProviderModels() {
  const orgId = useOrgId();
  const settings = useResource(orgId, (signal) => getSettings(orgId, signal));
  return settings.data?.chatModels ?? [];
}
