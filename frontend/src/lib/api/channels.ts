import {ChatAppearanceSchema, WidgetAppearanceSchema, type ChatAppearance, type WidgetAppearance} from './appearance';
import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';
import {ApiKeySchema} from './keys';

/** Limits from backend/app/schemas/channels.py. */
export const MAX_ORIGINS = 20;
export const MAX_CHANNEL_NAME = 80;
export const MAX_ALLOWED_USERS = 50;
/** What Vapi can speak: its end call phrases hold no more, so the paused message can also hang up. */
export const MAX_SPOKEN = 140;
export const MAX_GREETING = 300;
export const MAX_DAILY_LIMIT = 100_000;
/** A Slack member id: "U" or "W" and capital letters or digits. */
export const SLACK_USER = /^[UW][A-Z0-9]{8,14}$/;
/** A Telegram person the assistant may answer: a username in lowercase, or a numeric user id. */
export const TELEGRAM_USER = /^([1-9][0-9]{0,15}|@[a-z][a-z0-9_]{3,31})$/;
/** A phone number with its country code, as WhatsApp's allow list and human contact hold it. */
export const PHONE = /^\+[1-9][0-9]{6,14}$/;
/** An email sender the assistant may answer: an address, or a whole domain written @example.com. */
export const EMAIL_SENDER = /^([^\s@<>,;"()[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+|@[a-z0-9-]+(\.[a-z0-9-]+)+)$/i;

const common = {
  id: z.string(),
  name: z.string(),
  // Appended to the version's instructions on this channel only.
  instructions: z.string(),
  enabled: z.boolean(),
  status: z.enum(['off', 'attention', 'connected']),
  updated_at: z.string().nullable(),
  last_activity_at: z.string().nullable(),
  // The last failure of a test or a reply, while the channel needs attention.
  error: z.string().nullable(),
  // The pinned version, or null while the channel follows the latest. `version` is the one it serves now.
  version_pin: z.number().int().positive().nullable(),
  version: z.number().int().positive().nullable(),
};

/** What is known of the provider's side: nothing arrived, it confirmed the address, a secret does not fit, messages arrive, or this installation moved. */
const WebhookStateSchema = z.enum(['waiting', 'verified', 'refused', 'receiving', 'moved']);
export type WebhookState = z.output<typeof WebhookStateSchema>;

const ChannelSchema = z
  .discriminatedUnion('kind', [
    z.object({kind: z.literal('web'), ...common, config: z.object({title: z.string(), welcome: z.string().nullish(), appearance: ChatAppearanceSchema.nullish()})}),
    z.object({kind: z.literal('widget'), ...common, accepts_legacy_embed: z.boolean(), config: z.object({header_title: z.string().nullish(), appearance: WidgetAppearanceSchema.nullish(), allowed_origins: z.array(z.string()), welcome: z.string(), autofocus: z.boolean()})}),
    // The response API's keys come with its row, so opening its page needs no request.
    z.object({kind: z.literal('api'), ...common, config: z.object({}), keys: z.array(ApiKeySchema)}),
    // Vapi's address is null while the installation has no public address. A daily limit of null is no limit.
    z.object({kind: z.literal('vapi'), ...common, endpoint_url: z.string().nullable(), keys: z.array(ApiKeySchema), config: z.object({greeting: z.string(), paused_message: z.string(), waiting_message: z.string(), trouble_message: z.string(), daily_limit: z.number().int().nullable()})}),
    // Slack's event URL is null while the installation has no public address.
    z.object({kind: z.literal('slack'), ...common, config: z.object({allowed_users: z.array(z.string())}), webhook_url: z.string().nullable()}),
    // Gmail needs no public address: AskBase checks the inbox itself. Its app password is never returned.
    z.object({kind: z.literal('gmail'), ...common, config: z.object({address: z.string(), allowed_users: z.array(z.string()), answer_addresses: z.array(z.string()).default([]), sender_name: z.string().default('')})}),
    // Telegram needs no public address either. Its bot token is never returned.
    z.object({kind: z.literal('telegram'), ...common, config: z.object({username: z.string(), allowed_users: z.array(z.string())})}),
    // WhatsApp's keys are never returned. The verify token is not a secret: it is pasted into Meta beside the address.
    z.object({kind: z.literal('whatsapp'), ...common, webhook_url: z.string().nullable(), webhook_state: WebhookStateSchema, registered: z.boolean(), config: z.object({provider: z.enum(['meta', 'twilio']), number: z.string(), name: z.string(), verify_token: z.string(), contact: z.string(), daily_limit: z.number().int().nullable(), allowed_users: z.array(z.string())})}),
  ])
  .transform((row) => {
    const shared = {id: row.id, name: row.name, instructions: row.instructions, enabled: row.enabled, status: row.status, updatedAt: row.updated_at, lastActivityAt: row.last_activity_at, error: row.error, versionPin: row.version_pin, version: row.version};
    if (row.kind === 'web') return {kind: row.kind, ...shared, ...row.config};
    if (row.kind === 'widget') return {kind: row.kind, ...shared, headerTitle: row.config.header_title, appearance: row.config.appearance, acceptsLegacyEmbed: row.accepts_legacy_embed, allowedOrigins: row.config.allowed_origins, welcome: row.config.welcome, autofocus: row.config.autofocus};
    if (row.kind === 'api') return {kind: row.kind, ...shared, keys: row.keys};
    if (row.kind === 'vapi') return {kind: row.kind, ...shared, keys: row.keys, endpointUrl: row.endpoint_url, greeting: row.config.greeting, pausedMessage: row.config.paused_message, waitingMessage: row.config.waiting_message, troubleMessage: row.config.trouble_message, dailyLimit: row.config.daily_limit};
    if (row.kind === 'gmail') return {kind: row.kind, ...shared, address: row.config.address, allowedUsers: row.config.allowed_users, answerAddresses: row.config.answer_addresses, senderName: row.config.sender_name};
    if (row.kind === 'telegram') return {kind: row.kind, ...shared, username: row.config.username, allowedUsers: row.config.allowed_users};
    if (row.kind === 'whatsapp') return {kind: row.kind, ...shared, provider: row.config.provider, number: row.config.number, accountName: row.config.name, verifyToken: row.config.verify_token, contact: row.config.contact, dailyLimit: row.config.daily_limit, allowedUsers: row.config.allowed_users, webhookUrl: row.webhook_url, webhookState: row.webhook_state, registered: row.registered};
    return {kind: row.kind, ...shared, allowedUsers: row.config.allowed_users, webhookUrl: row.webhook_url};
  });

export type Channel = z.output<typeof ChannelSchema>;
export type ChannelKind = Channel['kind'];
export type WebChannel = Extract<Channel, {kind: 'web'}>;
export type WidgetChannel = Extract<Channel, {kind: 'widget'}>;
export type ApiChannel = Extract<Channel, {kind: 'api'}>;
export type VapiChannel = Extract<Channel, {kind: 'vapi'}>;
export type SlackChannel = Extract<Channel, {kind: 'slack'}>;
export type GmailChannel = Extract<Channel, {kind: 'gmail'}>;
export type TelegramChannel = Extract<Channel, {kind: 'telegram'}>;
export type WhatsAppChannel = Extract<Channel, {kind: 'whatsapp'}>;
/** Every kind there is, in the order the page lists them. */
export const CHANNEL_KINDS: readonly ChannelKind[] = ['web', 'widget', 'api', 'vapi', 'slack', 'gmail', 'telegram', 'whatsapp'];
/** Kinds added with a name alone. The others are added by connecting them with their credentials. */
export type AddableKind = Exclude<ChannelKind, 'slack' | 'gmail' | 'telegram' | 'whatsapp'>;

/** What can be changed on one channel: its name, instructions, switch, the websites allowed to embed the widget, or the people or senders it answers. */
export interface ChannelChanges {
  name?: string;
  instructions?: string;
  enabled?: boolean;
  title?: string;
  headerTitle?: string;
  appearance?: ChatAppearance | WidgetAppearance;
  welcome?: string;
  autofocus?: boolean;
  allowedOrigins?: string[];
  allowedUsers?: string[];
  /** Gmail: the account's addresses it answers for. Empty answers all mail in the inbox. */
  answerAddresses?: string[];
  /** Gmail: the name shown beside the address on replies. */
  senderName?: string;
  /** Vapi: what callers hear besides the answers. */
  greeting?: string;
  pausedMessage?: string;
  waitingMessage?: string;
  troubleMessage?: string;
  /** WhatsApp: how to reach a person. */
  contact?: string;
  /** Vapi and WhatsApp: answers in 24 hours, or null for no limit. */
  dailyLimit?: number | null;
}

const base = (orgId: string) => `${orgBase(orgId)}/channels`;

/** The organization's channels: as many of a kind as it has added, by kind and then name. */
export const listChannels = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, z.array(ChannelSchema), signal);

/** Adds a channel that needs no credentials. It starts off with its default settings. */
export const addChannel = (orgId: string, kind: AddableKind, name: string) => request(base(orgId), json('POST', {kind, name}), ChannelSchema);

const one = (orgId: string, channelId: string) => `${base(orgId)}/${encodeURIComponent(channelId)}`;

/** Removes a channel with its settings and credentials; removing an API channel also revokes its keys. */
export const removeChannel = (orgId: string, channelId: string) => requestNoContent(one(orgId, channelId), {method: 'DELETE'});

export function updateChannel(orgId: string, channelId: string, changes: ChannelChanges): Promise<Channel> {
  const settings = {
    title: changes.title, header_title: changes.headerTitle, appearance: changes.appearance, welcome: changes.welcome, autofocus: changes.autofocus,
    allowed_origins: changes.allowedOrigins, allowed_users: changes.allowedUsers, answer_addresses: changes.answerAddresses, sender_name: changes.senderName,
    greeting: changes.greeting, paused_message: changes.pausedMessage, waiting_message: changes.waitingMessage, trouble_message: changes.troubleMessage,
    daily_limit: changes.dailyLimit, contact: changes.contact,
  };
  const config = Object.values(settings).some((value) => value !== undefined) ? settings : undefined;
  const body = {name: changes.name, instructions: changes.instructions, enabled: changes.enabled, config};
  return request(one(orgId, channelId), json('PATCH', body), ChannelSchema);
}

/** Pins a channel to a version, or `null` to follow the latest version. */
export const setChannelVersion = (orgId: string, channelId: string, version: number | null) =>
  request(`${one(orgId, channelId)}/version`, json('PUT', {version}), ChannelSchema);

/** Both secrets are write-only: the server stores them encrypted and never returns them. */
export interface SlackConnection {
  name: string;
  botToken: string;
  signingSecret: string;
  allowedUsers: string[];
}

const SlackTestSchema = z.object({team: z.string(), bot: z.string()});

export const connectSlack = (orgId: string, connection: SlackConnection) =>
  request(`${base(orgId)}/slack`, json('POST', {name: connection.name, bot_token: connection.botToken, signing_secret: connection.signingSecret, allowed_users: connection.allowedUsers}), ChannelSchema);

/** Asks Slack who the saved token belongs to. */
export const testSlack = (orgId: string, channelId: string) => request(`${one(orgId, channelId)}/test`, {method: 'POST'}, SlackTestSchema);

/** The app password is write-only: the server stores it encrypted and never returns it. */
export interface GmailConnection {
  name: string;
  address: string;
  appPassword: string;
  allowedUsers: string[];
}

const GmailTestSchema = z.object({address: z.string()});

/** Logs in to Gmail's IMAP and SMTP with the app password before anything is saved. */
export const connectGmail = (orgId: string, connection: GmailConnection) =>
  request(`${base(orgId)}/gmail`, json('POST', {name: connection.name, address: connection.address, app_password: connection.appPassword, allowed_users: connection.allowedUsers}), ChannelSchema);

/** Logs in again with the saved app password and reports the address. */
export const testGmail = (orgId: string, channelId: string) => request(`${one(orgId, channelId)}/test`, {method: 'POST'}, GmailTestSchema);

/** The bot token is write-only: the server stores it encrypted and never returns it. */
export interface TelegramConnection {
  name: string;
  botToken: string;
  allowedUsers: string[];
}

const TelegramTestSchema = z.object({username: z.string(), name: z.string()});

/** Asks Telegram which bot the token belongs to before anything is saved. */
export const connectTelegram = (orgId: string, connection: TelegramConnection) =>
  request(`${base(orgId)}/telegram`, json('POST', {name: connection.name, bot_token: connection.botToken, allowed_users: connection.allowedUsers}), ChannelSchema);

/** Asks again with the saved token. */
export const testTelegram = (orgId: string, channelId: string) => request(`${one(orgId, channelId)}/test`, {method: 'POST'}, TelegramTestSchema);

/** Both keys are write-only: the server stores them encrypted and never returns them. */
export interface MetaConnection {
  name: string;
  phoneNumberId: string;
  accountId: string;
  accessToken: string;
  appSecret: string;
  contact: string;
  allowedUsers: string[];
}

/** Twilio's auth token both sends and proves who calls AskBase. It is write-only too. */
export interface TwilioConnection {
  name: string;
  accountSid: string;
  authToken: string;
  number: string;
  contact: string;
  allowedUsers: string[];
}

const WhatsAppTestSchema = z.object({number: z.string(), name: z.string(), registered: z.boolean(), connected: z.boolean()});

/** Checks the keys with Meta before anything is saved, then asks Meta to send the number's messages here. */
export const connectMeta = (orgId: string, connection: MetaConnection) =>
  request(`${base(orgId)}/whatsapp`, json('POST', {
    provider: 'meta', name: connection.name, phone_number_id: connection.phoneNumberId, account_id: connection.accountId, access_token: connection.accessToken,
    app_secret: connection.appSecret, contact: connection.contact, allowed_users: connection.allowedUsers,
  }), ChannelSchema);

/** Checks the account with Twilio before anything is saved, then points the number at this channel if Twilio lists it. */
export const connectTwilio = (orgId: string, connection: TwilioConnection) =>
  request(`${base(orgId)}/whatsapp`, json('POST', {
    provider: 'twilio', name: connection.name, account_sid: connection.accountSid, auth_token: connection.authToken, number: connection.number,
    contact: connection.contact, allowed_users: connection.allowedUsers,
  }), ChannelSchema);

/** Checks the saved keys, the number's registration and where its messages go. */
export const testWhatsApp = (orgId: string, channelId: string) => request(`${one(orgId, channelId)}/test`, {method: 'POST'}, WhatsAppTestSchema);

/** Registers the number with its six-digit PIN. The PIN is passed on and not kept. */
export const registerNumber = (orgId: string, channelId: string, pin: string) => request(`${one(orgId, channelId)}/registration`, json('POST', {pin}), ChannelSchema);

/** Points the number at this channel, also when it points at another service. */
export const relinkChannel = (orgId: string, channelId: string) => request(`${one(orgId, channelId)}/webhook`, {method: 'PUT'}, ChannelSchema);

export type CredentialKey = 'bot_token' | 'signing_secret' | 'app_password' | 'access_token' | 'app_secret' | 'auth_token';

export const replaceChannelCredentials = (orgId: string, channelId: string, credentials: Partial<Record<CredentialKey, string>>) =>
  request(`${one(orgId, channelId)}/credentials`, json('PUT', credentials), ChannelSchema);
