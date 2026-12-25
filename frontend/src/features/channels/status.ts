import {Globe, MessageSquare, TerminalSquare} from 'lucide-react';
import type {ComponentType, SVGProps} from 'react';
import {CHANNEL_KINDS, type Channel, type ChannelKind} from '@/lib/api';
import {GmailIcon} from '@/ui/icons/gmail';
import {SlackIcon} from '@/ui/icons/slack';
import {TelegramIcon} from '@/ui/icons/telegram';
import {VapiIcon} from '@/ui/icons/vapi';
import {WhatsAppIcon} from '@/ui/icons/whatsapp';

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** What each kind of channel is called, what it is, and what removing one does. A channel itself has a name of its own. */
export const CHANNEL_TYPES: Record<ChannelKind, {label: string; about: string; removal: string; icon: Icon}> = {
  web: {
    label: 'Web chat',
    about: 'A page with its own link',
    removal: 'Its hosted link stops working. Other channels keep their settings.',
    icon: Globe,
  },
  widget: {
    label: 'Widget',
    about: 'A button on your site',
    removal: 'This widget stops answering on all websites. Its embed code and allowed websites will stop working.',
    icon: MessageSquare,
  },
  api: {
    label: 'API',
    about: 'Answers in your own code',
    removal: 'Every key of this API channel is revoked and its requests are refused at once.',
    icon: TerminalSquare,
  },
  vapi: {
    label: 'Vapi',
    about: 'Phone calls',
    removal: 'Its keys are revoked, so calls through Vapi end with an error. Turn the channel off instead if callers should hear your paused message.',
    icon: VapiIcon,
  },
  slack: {
    label: 'Slack',
    about: 'Messages and mentions',
    removal: 'Its bot token and signing secret are deleted, and Slack messages to it are no longer answered.',
    icon: SlackIcon,
  },
  gmail: {
    label: 'Gmail',
    about: 'Replies to email',
    removal: 'Its app password is deleted, and email sent to its Gmail account is no longer answered.',
    icon: GmailIcon,
  },
  telegram: {
    label: 'Telegram',
    about: 'Messages to your bot',
    removal: 'Its bot token is deleted, and messages to the bot are no longer answered.',
    icon: TelegramIcon,
  },
  whatsapp: {
    label: 'WhatsApp',
    about: 'Messages to your number',
    removal: 'Its keys are deleted, and messages to the number are no longer answered. The number stays in your own account.',
    icon: WhatsAppIcon,
  },
};

/** How the kinds are grouped when one is added. */
export const CHANNEL_GROUPS: readonly {label: string; kinds: readonly ChannelKind[]}[] = [
  {label: 'Website', kinds: ['web', 'widget']},
  {label: 'Messages', kinds: ['whatsapp', 'telegram', 'slack', 'gmail']},
  {label: 'Phone and code', kinds: ['vapi', 'api']},
];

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
