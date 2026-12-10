import type {Role} from '@/lib/api';

export const ROLE_LABEL: Record<Role, string> = {owner: 'Owner', admin: 'Admin', member: 'Member'};

/** Whether `actor` may change or remove someone who is `target`: admins manage members and admins, only owners manage owners. */
export function canManage(actor: Role, target: Role): boolean {
  return actor === 'owner' || (actor === 'admin' && target !== 'owner');
}
