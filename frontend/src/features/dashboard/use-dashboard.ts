import {useOrgId} from '@/features/organizations/organization-context';
import {getDashboard, type DashboardDays} from '@/lib/api/dashboard';
import {useResource} from '@/lib/use-resource';

export function useDashboard(days: DashboardDays) {
  const orgId = useOrgId();
  return useResource(`dashboard:${orgId}:${days}`, signal => getDashboard(orgId, days, signal));
}
