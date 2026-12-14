import {validWebsiteUrl} from '@/features/sources/website-url';

export interface WebsiteField {
  id: number;
  value: string;
}

export function websiteOrigin(value: string): string | null {
  const site = value.trim();
  if (!/^https:\/\/[^/?#,]+\/?$/i.test(site) || !validWebsiteUrl(site)) return null;
  return new URL(site).origin.replace(/\.$/, '');
}

export function websiteFields(origins: string[]): WebsiteField[] {
  return (origins.length ? origins : ['']).map((value, id) => ({id, value}));
}

/** Ignore blank rows and keep only the first occurrence of each normalized origin. */
export function parseWebsiteFields(fields: WebsiteField[], normalize: (value: string) => string | null) {
  const entries = fields.map(({value}) => value.trim()).filter(Boolean).map(normalize);
  const origins = [...new Set(entries.filter((origin) => origin !== null))];
  return {origins, invalid: entries.includes(null)};
}

export function websiteList(fields: WebsiteField[]) {
  const {origins, invalid} = parseWebsiteFields(fields, websiteOrigin);
  return {origins, invalid: invalid || !origins.length};
}
