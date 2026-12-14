import {passageLocation} from '@/lib/format';

/** Where a source lives, short: the site and path for a web page, otherwise the page or chunk. */
export function sourceDetail(source: {kind?: string; source_url?: string | null; page: number | null; chunk: number}): string {
  if (source.kind === 'tool') return 'Tool result';
  if (source.source_url) {
    try {
      const url = new URL(source.source_url);
      return `${url.host}${url.pathname === '/' ? '' : url.pathname}`;
    } catch {
      // Not a URL: fall back to the passage location.
    }
  }
  return passageLocation(source);
}
