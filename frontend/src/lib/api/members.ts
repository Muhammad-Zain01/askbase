import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

export const ROLES = ['owner', 'admin', 'member'] as const;
export type Role = (typeof ROLES)[number];

const MemberSchema = z
  .object({user_id: z.string(), email: z.string(), name: z.string(), role: z.enum(ROLES), joined_at: z.string(), is_founder: z.boolean()})
  .transform((row) => ({userId: row.user_id, email: row.email, name: row.name, role: row.role, joinedAt: row.joined_at, isFounder: row.is_founder}));
export type Member = z.output<typeof MemberSchema>;

export const listMembers = (orgId: string, signal?: AbortSignal) => request(`${orgBase(orgId)}/members`, {method: 'GET'}, z.array(MemberSchema), signal);

export const changeRole = (orgId: string, userId: string, role: Role) => requestNoContent(`${orgBase(orgId)}/members/${encodeURIComponent(userId)}`, json('PATCH', {role}));

export const removeMember = (orgId: string, userId: string) => requestNoContent(`${orgBase(orgId)}/members/${encodeURIComponent(userId)}`, {method: 'DELETE'});

export const addTeamMember = (orgId: string, email: string, password?: string) =>
  request(`${orgBase(orgId)}/members`, json('POST', {email, password}), MemberSchema);
