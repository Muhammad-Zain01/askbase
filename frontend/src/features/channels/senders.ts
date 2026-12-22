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

export const MAX_ANSWER_ADDRESSES = 20;

/** The account's own addresses a Gmail channel answers for: the same box, but full addresses only. */
export function parseAddresses(text: string): {users: string[]; error: string} {
  const {users} = parseSenders(text);
  if (users.length > MAX_ANSWER_ADDRESSES) return {users, error: `Add at most ${MAX_ANSWER_ADDRESSES} addresses.`};
  if (users.some((user) => user.startsWith('@') || !EMAIL_SENDER.test(user))) {
    return {users, error: 'Enter full email addresses such as hi@example.com, separated by commas.'};
  }
  return {users, error: ''};
}
