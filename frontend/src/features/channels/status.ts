import {Globe, MessageSquare, TerminalSquare} from 'lucide-react';
import type {ComponentType, SVGProps} from 'react';
import {CHANNEL_KINDS, type Channel, type ChannelKind} from '@/lib/api';
import {GmailIcon} from '@/ui/icons/gmail';
import {SlackIcon} from '@/ui/icons/slack';
import {TelegramIcon} from '@/ui/icons/telegram';
import {VapiIcon} from '@/ui/icons/vapi';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** What each kind of channel is called, what it is, and what removing one does. A channel itself has a name of its own. */
export const CHANNEL_TYPES: Record<ChannelKind, {label: string; detail: string; about: string; removal: string; icon: Icon}> = {
  web: {
    label: 'Web chat',
    detail: 'Standalone chat page',
    about: 'Share a link to a standalone page where visitors can chat.',
    removal: 'Its hosted link stops working. Other channels keep their settings.',
    icon: Globe,
  },
  widget: {
    label: 'Widget',
    detail: 'Embedded website chat',
    about: 'Add a chat button to your website with a short embed code.',
    removal: 'This widget stops answering on all websites. Its embed code and allowed websites will stop working.',
    icon: MessageSquare,
  },
  api: {
    label: 'API',
    detail: 'Response API and OpenAI-compatible endpoint',
    about: 'Ask the assistant from your own server with an API key.',
    removal: 'Every key of this API channel is revoked and its requests are refused at once.',
    icon: TerminalSquare,
  },
  vapi: {
    label: 'Vapi',
    detail: 'Phone calls answered through Vapi',
    about: 'Answer phone calls. Vapi handles the voice and AskBase writes the answers.',
    removal: 'Its keys are revoked, so calls through Vapi end with an error. Turn the channel off instead if callers should hear your paused message.',
    icon: VapiIcon,
  },
  slack: {
    label: 'Slack',
    detail: 'Direct messages and mentions from allowed people',
    about: 'Answer direct messages and mentions in your Slack workspace.',
    removal: 'Its bot token and signing secret are deleted, and Slack messages to it are no longer answered.',
    icon: SlackIcon,
  },
  gmail: {
    label: 'Gmail',
    detail: 'Email replies, to everyone or only allowed senders',
    about: 'Answer email sent to a Gmail account from the senders you allow, in the same thread.',
    removal: 'Its app password is deleted, and email sent to its Gmail account is no longer answered.',
    icon: GmailIcon,
  },
  telegram: {
    label: 'Telegram',
    detail: 'Private chats with your bot, for everyone or only allowed people',
    about: 'Answer private messages to a Telegram bot. No public address is needed.',
    removal: 'Its bot token is deleted, and messages to the bot are no longer answered.',
    icon: TelegramIcon,
  },
};

export type Tone = 'success' | 'warning' | 'neutral';

/** What the status filter offers. A channel that needs attention is on, but is listed under its own heading. */
export type StatusKey = 'live' | 'off' | 'attention';
export const STATUS_KEYS: readonly StatusKey[] = ['live', 'off', 'attention'];
export const STATUS_LABELS: Record<StatusKey, string> = {live: 'Live', off: 'Off', attention: 'Needs attention'};

export function statusKey(channel: Channel): StatusKey {
  if (channel.status === 'attention') return 'attention';
  return channel.enabled ? 'live' : 'off';
}

export function channelStatus(channel: Channel): {label: string; tone: Tone} {
  const key = statusKey(channel);
  if (key === 'attention') return {label: STATUS_LABELS[key], tone: 'warning'};
  if (key === 'off') return {label: STATUS_LABELS[key], tone: 'neutral'};
  return channel.version === null ? {label: 'Live · No version', tone: 'warning'} : {label: STATUS_LABELS[key], tone: 'success'};
}

/** The version a channel serves: "Follows latest · Version 8" or "Pinned · Version 7". */
export function channelVersion(channel: Channel): string {
  if (channel.version === null) return 'No version yet';
  return `${channel.versionPin === null ? 'Follows latest' : 'Pinned'} · Version ${channel.version}`;
}

/** A name for a new channel of this kind that none of the existing channels uses: "Web chat", then "Web chat 2". */
export function suggestedName(kind: ChannelKind, taken: readonly string[]): string {
  const {label} = CHANNEL_TYPES[kind];
  const used = new Set(taken.map((name) => name.toLowerCase()));
  for (let number = 1; ; number += 1) {
    const name = number === 1 ? label : `${label} ${number}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** The page's order: by kind, then by name. */
export function sortChannels(channels: readonly Channel[]): Channel[] {
  return [...channels].sort((a, b) => CHANNEL_KINDS.indexOf(a.kind) - CHANNEL_KINDS.indexOf(b.kind) || a.name.localeCompare(b.name));
}
