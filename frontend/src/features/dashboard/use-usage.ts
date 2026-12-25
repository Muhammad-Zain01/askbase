import {useOrgId} from '@/features/organizations/organization-context';
import type {DashboardDays} from '@/lib/api/dashboard';
import {getUsage} from '@/lib/api/usage';
import {useResource} from '@/lib/use-resource';

/** The recorded usage of the period, loaded once for the Spend card, its panel and the operations. Only for owners and admins. */
export function useUsage(days: DashboardDays, admin: boolean) {
  const org = useOrgId();
  return useResource(admin ? `usage:${org}:${days}` : null, signal => getUsage(org, days, signal));
}
