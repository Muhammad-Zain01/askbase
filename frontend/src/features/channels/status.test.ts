import {expect, it} from 'vitest';
import type {Channel} from '@/lib/api';
import {channelRelease, channelStatus} from './status';

const web = (overrides: Partial<Channel>) => ({kind: 'web', enabled: true, status: 'connected', updatedAt: 't', releasePin: null, release: 8, allowedOrigins: [], error: null, ...overrides}) as Channel;

it('says which release a channel serves and why', () => {
  expect(channelRelease(web({}))).toBe('Follows latest · Release 8');
  expect(channelRelease(web({releasePin: 7, release: 7}))).toBe('Pinned · Release 7');
  expect(channelRelease(web({release: null}))).toBe('No release yet');
});

it('shows on, off, setup and attention', () => {
  expect(channelStatus(web({enabled: false, status: 'setup'}))).toEqual({label: 'Needs setup', tone: 'neutral'});
  expect(channelStatus(web({}))).toEqual({label: 'On', tone: 'success'});
  expect(channelStatus(web({enabled: false, status: 'off'}))).toEqual({label: 'Off', tone: 'neutral'});
  expect(channelStatus(web({status: 'attention'})).tone).toBe('warning');
  expect(channelStatus(web({release: null})).tone).toBe('warning');
});
