// The websites allowed to embed the widget. Mirrors backend/app/schemas/channels.py so mistakes show before saving.
import {MAX_ORIGINS} from '@/lib/api/channels';
import {parseWebsiteFields, type WebsiteField} from '@/features/settings/website-fields';

/** `https://example.com` for a website address, or null when it is not a bare origin (a path, another scheme...). */
export function normalizeOrigin(value: string): string | null {
  const text = value.trim();
  if (!/^https?:\/\/[^/?#,;'*\\\s]+\/?$/i.test(text)) return null;
  try {
    const url = new URL(text);
    return (url.pathname === '/' || url.pathname === '') && !url.search && !url.hash && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

/** The origins to send, or why the fields cannot be saved. Blank and repeated rows are ignored. */
export function checkOrigins(fields: WebsiteField[]): {origins: string[]; error?: string} {
  const {origins, invalid} = parseWebsiteFields(fields, normalizeOrigin);
  if (invalid) return {origins, error: 'Enter a valid website address in each field.'};
  if (origins.length > MAX_ORIGINS) return {origins, error: `Allow at most ${MAX_ORIGINS} websites.`};
  return {origins};
}

export function sameOrigins(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((origin, index) => origin === b[index]);
}
