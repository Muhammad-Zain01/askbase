/** 512 -> '512 B', 20480 -> '20 KB', 1572864 -> '1.5 MB' */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** (1, 'passage') -> '1 passage', (3, 'passage') -> '3 passages' */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : plural}`;
}

/** Where a passage sits in its source: 'Page 4' for PDFs, 'Chunk 2' for text files without pages. */
export function passageLocation({page, chunk}: {page: number | null; chunk: number}): string {
  return page === null ? `Chunk ${chunk}` : `Page ${page}`;
}

/** '2026-12-01T12:38:59+00:00' -> 'Dec 1, 2026, 5:38 PM' in the viewer's time zone. Unreadable input is shown as is. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {dateStyle: 'medium', timeStyle: 'short'}).format(date);
}

/** '2026-12-22T14:46:19Z' -> 'Dec 22, 2026' in the viewer's time zone. Unreadable input is shown as is. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {dateStyle: 'medium'}).format(date);
}

/** How long between two ISO times: '850 ms', '3.2 s', '2 min 5 s'. Null when either is missing or unreadable. */
export function formatDuration(startIso: string, endIso: string | null): string | null {
  if (!endIso) return null;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** How long ago, for lists: 'Just now', '5 min ago', '3 h ago', 'Yesterday', '4 days ago', then the date ('Mar 5'). */
export function formatRelative(iso: string, now: number = Date.now()): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return iso;
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  const then = new Date(time);
  const year = then.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
  return new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', year}).format(then);
}

/** 75000 -> '1m 15s', 42000 -> '42s'. A negative or unreadable time shows as '0s'. */
export function formatElapsed(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
