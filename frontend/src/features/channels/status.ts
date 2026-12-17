import type {Channel, ChannelKind} from '@/lib/api';

/** What the list calls each channel. */
export const CHANNEL_NAMES: Record<ChannelKind, {name: string; detail: string}> = {
  web: {name: 'Web chat', detail: 'Hosted page and website widget'},
  api: {name: 'API', detail: 'Response API and OpenAI-compatible endpoint'},
  slack: {name: 'Slack', detail: 'Direct messages and mentions from allowed people'},
};

export type Tone = 'success' | 'warning' | 'neutral';

export function channelStatus(channel: Channel): {label: string; tone: Tone} {
  if (channel.status === 'setup') return {label: 'Needs setup', tone: 'neutral'};
  if (channel.status === 'attention') return {label: 'Needs attention', tone: 'warning'};
  if (!channel.enabled) return {label: 'Off', tone: 'neutral'};
  return channel.release === null ? {label: 'On · No release', tone: 'warning'} : {label: 'On', tone: 'success'};
}

/** The release a channel serves: "Follows latest · Release 8" or "Pinned · Release 7". */
export function channelRelease(channel: Channel): string {
  if (channel.release === null) return 'No release yet';
  return `${channel.releasePin === null ? 'Follows latest' : 'Pinned'} · Release ${channel.release}`;
}
