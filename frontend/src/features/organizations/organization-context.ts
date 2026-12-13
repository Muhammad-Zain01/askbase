import {createContext, useContext} from 'react';
import type {OrganizationSetup} from '@/lib/api/setup';
import type {Organization} from '@/lib/api';

export interface OrganizationState {
  organizations: Organization[];
  /** The organization the person is working in. Everything on screen belongs to it. */
  current: Organization | null;
  select: (orgId: string) => void;
  /** Creates an organization and switches to it. Throws an ApiError the form shows. */
  create: (setup: OrganizationSetup) => Promise<void>;
  /** Throws an ApiError the form shows. */
  rename: (name: string) => Promise<void>;
}

export const OrganizationContext = createContext<OrganizationState | null>(null);

export function useOrganizationSetup() {
  const state = useContext(OrganizationContext);
  if (!state) throw new Error('Organization setup needs an OrganizationProvider.');
  return state;
}

/** All workspace pages except organization setup have a selected organization. */
export function useOrganizations() {
  const state = useOrganizationSetup();
  if (!state.current) throw new Error('The workspace requires an organization.');
  return {...state, current: state.current};
}

/** True for owners and admins, who may change settings, publish and manage keys and people. */
export function useIsAdmin(): boolean {
  return useOrganizations().current.role !== 'member';
}

/** The id of the current organization, for API calls. */
export function useOrgId(): string {
  return useOrganizations().current.id;
}
