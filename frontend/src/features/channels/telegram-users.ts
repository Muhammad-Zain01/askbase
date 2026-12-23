import {MAX_ALLOWED_USERS, TELEGRAM_USER} from '@/lib/api';

/** The Telegram people in a box where they are typed separated by commas, spaces or lines: usernames, lowercased, or numeric ids, without repeats. */
export function parseTelegramUsers(text: string): {users: string[]; error: string} {
  const users = [...new Set(text.split(/[\s,;]+/).filter(Boolean).map((user) => user.toLowerCase()))];
  if (users.length > MAX_ALLOWED_USERS) return {users, error: `Allow at most ${MAX_ALLOWED_USERS} people.`};
  if (users.some((user) => !TELEGRAM_USER.test(user))) {
    return {users, error: 'Enter usernames such as @ann_lee, or numeric user ids, separated by commas.'};
  }
  return {users, error: ''};
}
