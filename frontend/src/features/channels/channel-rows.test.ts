import {expect, it} from 'vitest';
import {dropped, EMPTY_OVERLAY, filterChannels, isFiltered, NO_FILTERS, readFilters, saved, withOverlay, writeFilters} from './channel-rows';
import {channel} from './channel-fixtures';

const channels = [
  channel({id: '1', kind: 'web', name: 'Docs'}),
  channel({id: '2', kind: 'web', name: 'Shop', enabled: false, status: 'off'}),
  channel({id: '3', kind: 'slack', name: 'Support Slack', status: 'attention', error: 'Revoked'}),
  channel({id: '4', kind: 'gmail', name: 'Help desk', address: 'help@example.org'}),
  channel({id: '5', kind: 'api', name: 'API'}),
];
const ids = (rows: readonly {id: string}[]) => rows.map((row) => row.id);

it('reads the filters from the address and ignores what it does not know', () => {
  expect(readFilters(new URLSearchParams('q=docs&kind=web&status=off'))).toEqual({search: 'docs', kind: 'web', status: 'off'});
  expect(readFilters(new URLSearchParams('kind=fax&status=sleepy'))).toEqual(NO_FILTERS);
});

it('writes only what is not at its default, and reads it back', () => {
  expect(writeFilters(NO_FILTERS).toString()).toBe('');
  const filters = {search: 'a b', kind: 'slack', status: 'attention'} as const;
  expect(readFilters(writeFilters(filters))).toEqual(filters);
  expect(isFiltered(NO_FILTERS)).toBe(false);
  expect(isFiltered({...NO_FILTERS, search: ' '})).toBe(false);
  expect(isFiltered({...NO_FILTERS, kind: 'api'})).toBe(true);
});

it('narrows the list that is already loaded by search, kind and status, in the page order', () => {
  expect(ids(filterChannels(channels, NO_FILTERS).rows)).toEqual(['1', '2', '5', '3', '4']);
  expect(ids(filterChannels(channels, {...NO_FILTERS, kind: 'web'}).rows)).toEqual(['1', '2']);
  expect(ids(filterChannels(channels, {...NO_FILTERS, status: 'off'}).rows)).toEqual(['2']);
  expect(ids(filterChannels(channels, {...NO_FILTERS, status: 'attention'}).rows)).toEqual(['3']);
  expect(ids(filterChannels(channels, {...NO_FILTERS, search: 'SLACK'}).rows)).toEqual(['3']);
  expect(ids(filterChannels(channels, {...NO_FILTERS, search: 'example.org'}).rows)).toEqual(['4']);
  const bot = channel({id: '6', kind: 'telegram', name: 'Bot', username: 'helper_bot'});
  expect(ids(filterChannels([...channels, bot], {...NO_FILTERS, search: '@helper'}).rows)).toEqual(['6']);
  expect(ids(filterChannels(channels, {search: 'shop', kind: 'web', status: 'live'}).rows)).toEqual([]);
  expect(ids(filterChannels(channels, {search: 'chat', kind: 'web', status: 'live'}).rows)).toEqual(['1']);
});

it('counts each kind and status among the rows the other filters allow', () => {
  const {kinds, statuses} = filterChannels(channels, {...NO_FILTERS, kind: 'web'});
  expect(kinds).toEqual({web: 2, widget: 0, api: 1, vapi: 0, slack: 1, gmail: 1, telegram: 0, whatsapp: 0});
  expect(statuses).toEqual({live: 1, off: 1, attention: 0});
  expect(filterChannels(channels, {...NO_FILTERS, status: 'live'}).kinds).toEqual({web: 1, widget: 0, api: 1, vapi: 0, slack: 0, gmail: 1, telegram: 0, whatsapp: 0});
});

it('lays what a page saved, added and removed over the loaded list until the next load', () => {
  const renamed = channel({id: '1', kind: 'web', name: 'Documentation'});
  const added = channel({id: '6', kind: 'web', name: 'Blog'});
  let overlay = saved(channels, EMPTY_OVERLAY, renamed);
  overlay = saved(channels, overlay, added);
  overlay = dropped(channels, overlay, '5');
  expect(withOverlay(channels, overlay)?.map((row) => row.name)).toEqual(['Blog', 'Documentation', 'Shop', 'Support Slack', 'Help desk']);
  // A fresh load is the server's own answer, so the overlay no longer applies.
  expect(withOverlay([...channels], overlay)).toHaveLength(5);
  expect(withOverlay(undefined, overlay)).toBeUndefined();
});

it('keeps a channel saved after it was removed and added back', () => {
  const overlay = saved(channels, dropped(channels, EMPTY_OVERLAY, '2'), channel({id: '2', kind: 'web', name: 'Shop'}));
  expect(withOverlay(channels, overlay)).toHaveLength(5);
});

it('ignores stale responses after a later section save', () => {
  const earlier = channel({id: '1', name: 'New', updatedAt: '2026-12-19T01:00:00.000001+00:00'});
  const latest = {...earlier, instructions: 'New policy', updatedAt: '2026-12-19T01:00:00.000002+00:00'};
  const overlay = saved(channels, saved(channels, EMPTY_OVERLAY, latest), earlier);
  expect(withOverlay(channels, overlay)?.find(row => row.id === '1')).toEqual(latest);
});

it('filters Widget independently and restores the selection from the URL', () => {
  const widget = channel({id: 'site', kind: 'widget', name: 'Docs embed'});
  const filters = readFilters(new URLSearchParams('kind=widget'));
  expect(writeFilters(filters).get('kind')).toBe('widget');
  expect(filterChannels([...channels, widget], filters).rows).toEqual([widget]);
});
