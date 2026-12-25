import {EMAIL_SENDER, MAX_ALLOWED_USERS, PHONE} from '@/lib/api';

/** A number as it is saved: spaces, dashes, dots and brackets are removed. */
export const cleanPhone = (text: string) => text.replace(/[\s().\-\u00a0\u2010-\u2015]/g, '');

/** The phone numbers in a box where they are typed separated by commas or lines, without repeats. */
export function parsePhones(text: string): {users: string[]; error: string} {
  const users = [...new Set(text.split(/[,;\n]+/).map(cleanPhone).filter(Boolean))];
  if (users.length > MAX_ALLOWED_USERS) return {users, error: `Allow at most ${MAX_ALLOWED_USERS} people.`};
  if (users.some((user) => !PHONE.test(user))) return {users, error: 'Enter numbers with the country code, such as +15551234567, separated by commas.'};
  return {users, error: ''};
}

/** How to reach a person: an email, a phone number or an HTTPS page. The server checks it again. */
export function contactError(text: string, ownNumber?: string): string {
  const value = text.trim();
  if (!value) return 'Enter how people can reach your team.';
  const phone = cleanPhone(value);
  if (ownNumber && phone === ownNumber) return 'Enter a different way. This number is the one the assistant answers.';
  if (PHONE.test(phone) || (!/^@|:|\//.test(value) && EMAIL_SENDER.test(value))) return '';
  return /^https:\/\/[^\s<>"'`{}@]+\.[^\s<>"'`{}@]+$/.test(value) ? '' : 'Enter an email address, a phone number with the country code, or a page that starts with https://.';
}
