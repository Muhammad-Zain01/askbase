import {expect, it} from 'vitest';
import {CHANNEL_KINDS, type Channel} from '@/lib/api';
import {CHANNEL_GROUPS, channelVersion, channelStatus, sortChannels, suggestedName} from './status';

const web = (overrides: Partial<Channel>) => ({id: 'c1', name: 'Web chat', instructions: '', kind: 'web', enabled: true, status: 'connected', updatedAt: 't', versionPin: null, version: 8, title: '', error: null, ...overrides}) as Channel;

it('says which version a channel serves and why', () => {
  expect(channelVersion(web({}))).toBe('Follows latest · Version 8');
  expect(channelVersion(web({versionPin: 7, version: 7}))).toBe('Pinned · Version 7');
  expect(channelVersion(web({version: null}))).toBe('No version yet');
});

it('shows live, off and attention', () => {
  expect(channelStatus(web({}))).toEqual({label: 'Live', tone: 'success'});
  expect(channelStatus(web({enabled: false, status: 'off'}))).toEqual({label: 'Off', tone: 'neutral'});
  expect(channelStatus(web({status: 'attention'}))).toEqual({label: 'Needs attention', tone: 'warning'});
  expect(channelStatus(web({version: null})).tone).toBe('warning');
});

it('suggests the first unused name for a new channel of a kind', () => {
  expect(suggestedName('web', [])).toBe('Web chat');
  expect(suggestedName('web', ['Web chat'])).toBe('Web chat 2');
  expect(suggestedName('web', ['web chat', 'Web chat 2', 'Docs'])).toBe('Web chat 3');
  expect(suggestedName('slack', ['Web chat'])).toBe('Slack');
});

it('lists channels by kind and then by name, however many there are of a kind', () => {
  const channel = (id: string, kind: string, name: string) => ({...web({}), id, kind, name}) as Channel;
  const sorted = sortChannels([channel('3', 'slack', 'Support'), channel('2', 'web', 'Web chat'), channel('1', 'web', 'Docs'), channel('4', 'api', 'API')]);
  expect(sorted.map((item) => item.id)).toEqual(['1', '2', '4', '3']);
});

it('offers every kind once when a channel is added', () => {
  expect(CHANNEL_GROUPS.flatMap(({kinds}) => kinds).sort()).toEqual([...CHANNEL_KINDS].sort());
});
