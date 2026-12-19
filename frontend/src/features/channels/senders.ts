import {EMAIL_SENDER, MAX_ALLOWED_USERS} from '@/lib/api';

/**
 * The email senders in a box where people type them separated by commas, spaces or lines: addresses such as
 * person@example.com or whole domains such as @example.com, lowercased and without repeats. Comparing two lists is
 * `sameUsers` from the Slack list, which is the same editor for another kind of id.
 */
export function parseSenders(text: string): {users: string[]; error: string} {
  const users = [...new Set(text.split(/[\s,;]+/).filter(Boolean).map((sender) => sender.toLowerCase()))];
  if (users.length > MAX_ALLOWED_USERS) return {users, error: `Allow at most ${MAX_ALLOWED_USERS} senders.`};
  if (users.some((user) => !EMAIL_SENDER.test(user))) {
    return {users, error: 'Enter email addresses such as person@example.com, or a whole domain such as @example.com, separated by commas.'};
  }
  return {users, error: ''};
}
