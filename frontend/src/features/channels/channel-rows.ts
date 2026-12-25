import {CHANNEL_KINDS, type Channel, type ChannelKind} from '@/lib/api';
import {CHANNEL_TYPES, STATUS_KEYS, sortChannels, statusKey, type StatusKey} from './status';

/** What the table is narrowed to. It lives in the address (`?q=…&kind=…&status=…`), so Back returns to the same view. */
export interface ChannelFilters {
  search: string;
  kind: ChannelKind | 'all';
  status: StatusKey | 'all';
}

export const NO_FILTERS: ChannelFilters = {search: '', kind: 'all', status: 'all'};

export function readFilters(params: URLSearchParams): ChannelFilters {
  const kind = params.get('kind');
  const status = params.get('status');
  return {
    search: params.get('q') ?? '',
    kind: CHANNEL_KINDS.find((option) => option === kind) ?? 'all',
    status: STATUS_KEYS.find((option) => option === status) ?? 'all',
  };
}

/** The address for a set of filters: anything left at its default is left out. */
export function writeFilters(filters: ChannelFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.search) params.set('q', filters.search);
  if (filters.kind !== 'all') params.set('kind', filters.kind);
  if (filters.status !== 'all') params.set('status', filters.status);
  return params;
}

export const isFiltered = (filters: ChannelFilters) => filters.search.trim() !== '' || filters.kind !== 'all' || filters.status !== 'all';

/** What the search looks in: the name, the kind and, the connected account. */
function haystack(channel: Channel): string {
  return [channel.name, CHANNEL_TYPES[channel.kind].label, channel.kind === 'gmail' ? channel.address : channel.kind === 'telegram' ? `@${channel.username}` : channel.kind === 'whatsapp' ? channel.number : ''].join(' ').toLowerCase();
}

/** The rows that match, in the page's order, and how many there are of each kind and status among those the other filters allow. */
export function filterChannels(channels: readonly Channel[], filters: ChannelFilters) {
  const query = filters.search.trim().toLowerCase();
  const matching = (kind: ChannelFilters['kind'], status: ChannelFilters['status']) =>
    channels.filter((channel) =>
      (kind === 'all' || channel.kind === kind) && (status === 'all' || statusKey(channel) === status) && haystack(channel).includes(query));
  return {
    rows: sortChannels(matching(filters.kind, filters.status)),
    kinds: Object.fromEntries(CHANNEL_KINDS.map((kind) => [kind, matching(kind, filters.status).length])) as Record<ChannelKind, number>,
    statuses: Object.fromEntries(STATUS_KEYS.map((status) => [status, matching(filters.kind, status).length])) as Record<StatusKey, number>,
  };
}

/** Saved, added and removed rows over the list they were made against. The next load is the server's own answer. */
export interface Overlay {
  source: readonly Channel[] | undefined;
  rows: readonly Channel[];
  removed: readonly string[];
}

export const EMPTY_OVERLAY: Overlay = {source: undefined, rows: [], removed: []};

/** The loaded list with this page's changes on top, in the page's order. */
export function withOverlay(loaded: readonly Channel[] | undefined, overlay: Overlay): Channel[] | undefined {
  if (!loaded) return undefined;
  const mine = overlay.source === loaded ? overlay : EMPTY_OVERLAY;
  return sortChannels([
    ...loaded.map((row) => mine.rows.find((saved) => saved.id === row.id) ?? row),
    ...mine.rows.filter((row) => !loaded.some((item) => item.id === row.id)),
  ].filter((row) => !mine.removed.includes(row.id)));
}

export function saved(loaded: readonly Channel[] | undefined, overlay: Overlay, channel: Channel): Overlay {
  const mine = overlay.source === loaded ? overlay : EMPTY_OVERLAY;
  // Writes serialize under the organization lock. Keep the full precision of the
  // server's UTC timestamp when replies for independent sections arrive out of order.
  const current = mine.rows.find(row => row.id === channel.id) ?? loaded?.find(row => row.id === channel.id);
  if (current?.updatedAt && channel.updatedAt && current.updatedAt > channel.updatedAt) return mine;
  return {source: loaded, rows: [...mine.rows.filter((row) => row.id !== channel.id), channel], removed: mine.removed.filter((id) => id !== channel.id)};
}

export function dropped(loaded: readonly Channel[] | undefined, overlay: Overlay, id: string): Overlay {
  const mine = overlay.source === loaded ? overlay : EMPTY_OVERLAY;
  return {source: loaded, rows: mine.rows.filter((row) => row.id !== id), removed: [...mine.removed, id]};
}
