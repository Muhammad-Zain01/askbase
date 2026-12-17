import {MAX_ALLOWED_USERS, SLACK_USER} from '@/lib/api';

/** The Slack member ids in a box where people type them separated by commas, spaces or lines, without repeats. */
export function parseUsers(text: string): {users: string[]; error: string} {
  const users = [...new Set(text.split(/[\s,]+/).filter(Boolean))];
  if (users.length > MAX_ALLOWED_USERS) return {users, error: `Allow at most ${MAX_ALLOWED_USERS} people.`};
  if (users.some((user) => !SLACK_USER.test(user))) return {users, error: 'Enter Slack member ids such as U012ABCDEF, separated by commas.'};
  return {users, error: ''};
}

export const sameUsers = (a: string[], b: string[]) => a.length === b.length && a.every((user, index) => user === b[index]);
