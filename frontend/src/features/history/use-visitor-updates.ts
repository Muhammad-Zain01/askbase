import {useEffect} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {orgBase} from '@/lib/api/http';

export const VISITOR_REFRESH_FALLBACK_MS = 30_000;

export function useVisitorUpdates(reload: () => void) {
  const orgId = useOrgId();

  useEffect(() => {
    const updates = new EventSource(`${orgBase(orgId)}/visitors/updates`);
    updates.onmessage = reload;
    const refreshOnReturn = () => {
      if (!document.hidden) reload();
    };
    document.addEventListener('visibilitychange', refreshOnReturn);

    return () => {
      updates.close();
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [orgId, reload]);
}
