import {z} from 'zod';
import {json, request} from './http';
import type {OrganizationSetup} from './setup';
import {ROLES} from './members';

const OrganizationSchema = z
  .object({id: z.string(), name: z.string(), role: z.enum(ROLES), created_at: z.string(), updated_at: z.string()})
  .transform((row) => ({id: row.id, name: row.name, role: row.role, createdAt: row.created_at, updatedAt: row.updated_at}));

export type Organization = z.output<typeof OrganizationSchema>;

/** Limit from backend/app/schemas/organization.py. */
export const MAX_ORGANIZATION_NAME = 120;

const base = '/api/v1/orgs';

export const listOrganizations = (signal?: AbortSignal) => request(base, {method: 'GET'}, z.array(OrganizationSchema), signal);

export const createOrganization = (setup: OrganizationSetup) => request(base, json('POST', setup), OrganizationSchema);

export const renameOrganization = (orgId: string, name: string) => request(`${base}/${encodeURIComponent(orgId)}`, json('PATCH', {name}), OrganizationSchema);
