import type {Organization} from '@/lib/api';

/** Where the browser remembers which organization was open last. */
export const STORAGE_KEY = 'askbase.organization';

/** The remembered organization if it still exists, otherwise the first one. Null when there are none. */
export function chooseOrganization(organizations: Organization[], rememberedId: string | null): Organization | null {
  return organizations.find((organization) => organization.id === rememberedId) ?? organizations[0] ?? null;
}
