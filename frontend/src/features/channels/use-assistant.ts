import {useOrgId} from '@/features/organizations/organization-context';
import {getAssistant} from '@/lib/api/assistant';
import {useResource} from '@/lib/use-resource';

/** The organization's assistant. `reload` fetches it again after a change elsewhere (a version was published). */
export function useAssistant() {
  const orgId = useOrgId();
  return useResource('assistant', (signal) => getAssistant(orgId, signal));
}
