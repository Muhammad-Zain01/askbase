import {ChatAppearanceSchema, WidgetAppearanceSchema, type ChatAppearance, type WidgetAppearance} from './appearance';
import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

/** Limits from backend/app/schemas/channels.py. */
export const MAX_ORIGINS = 20;
export const MAX_KEY_NAME = 80;
export const MAX_CHANNEL_NAME = 80;
export const MAX_ALLOWED_USERS = 50;
/** A Slack member id: "U" or "W" and capital letters or digits. */
export const SLACK_USER = /^[UW][A-Z0-9]{8,14}$/;
/** A Telegram person the assistant may answer: a username in lowercase, or a numeric user id. */
export const TELEGRAM_USER = /^([1-9][0-9]{0,15}|@[a-z][a-z0-9_]{3,31})$/;
/** An email sender the assistant may answer: an address, or a whole domain written @example.com. */
export const EMAIL_SENDER = /^([^\s@<>,;"()[\]\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+|@[a-z0-9-]+(\.[a-z0-9-]+)+)$/i;

const ApiKeySchema = z
  .object({id: z.string(), name: z.string(), prefix: z.string(), created_at: z.string()})
  .transform((row) => ({id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at}));

const CreatedKeySchema = z
  .object({id: z.string(), name: z.string(), prefix: z.string(), created_at: z.string(), key: z.string()})
  .transform((row) => ({id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at, key: row.key}));

export type ApiKey = z.output<typeof ApiKeySchema>;
/** A key just created. `key` is the only copy there will ever be. */
export type CreatedApiKey = z.output<typeof CreatedKeySchema>;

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

const ChannelSchema = z
  .discriminatedUnion('kind', [
    z.object({kind: z.literal('web'), ...common, config: z.object({title: z.string(), welcome: z.string().nullish(), appearance: ChatAppearanceSchema.nullish()})}),
    z.object({kind: z.literal('widget'), ...common, accepts_legacy_embed: z.boolean(), config: z.object({header_title: z.string().nullish(), appearance: WidgetAppearanceSchema.nullish(), allowed_origins: z.array(z.string()), welcome: z.string(), autofocus: z.boolean()})}),
    // The response API's keys come with its row, so opening its page needs no request.
    z.object({kind: z.literal('api'), ...common, config: z.object({}), keys: z.array(ApiKeySchema)}),
    // Slack's event URL is null while the installation has no public address.
    z.object({kind: z.literal('slack'), ...common, config: z.object({allowed_users: z.array(z.string())}), webhook_url: z.string().nullable()}),
    // Gmail needs no public address: AskBase checks the inbox itself. Its app password is never returned.
    z.object({kind: z.literal('gmail'), ...common, config: z.object({address: z.string(), allowed_users: z.array(z.string()), answer_addresses: z.array(z.string()).default([]), sender_name: z.string().default('')})}),
    // Telegram needs no public address either. Its bot token is never returned.
    z.object({kind: z.literal('telegram'), ...common, config: z.object({username: z.string(), allowed_users: z.array(z.string())})}),
  ])
  .transform((row) => {
    const shared = {id: row.id, name: row.name, instructions: row.instructions, enabled: row.enabled, status: row.status, updatedAt: row.updated_at, lastActivityAt: row.last_activity_at, error: row.error, versionPin: row.version_pin, version: row.version};
    if (row.kind === 'web') return {kind: row.kind, ...shared, ...row.config};
    if (row.kind === 'widget') return {kind: row.kind, ...shared, headerTitle: row.config.header_title, appearance: row.config.appearance, acceptsLegacyEmbed: row.accepts_legacy_embed, allowedOrigins: row.config.allowed_origins, welcome: row.config.welcome, autofocus: row.config.autofocus};
    if (row.kind === 'api') return {kind: row.kind, ...shared, keys: row.keys};
    if (row.kind === 'gmail') return {kind: row.kind, ...shared, address: row.config.address, allowedUsers: row.config.allowed_users, answerAddresses: row.config.answer_addresses, senderName: row.config.sender_name};
    if (row.kind === 'telegram') return {kind: row.kind, ...shared, username: row.config.username, allowedUsers: row.config.allowed_users};
    return {kind: row.kind, ...shared, allowedUsers: row.config.allowed_users, webhookUrl: row.webhook_url};
  });

export type Channel = z.output<typeof ChannelSchema>;
export type ChannelKind = Channel['kind'];
export type WebChannel = Extract<Channel, {kind: 'web'}>;
export type WidgetChannel = Extract<Channel, {kind: 'widget'}>;
export type ApiChannel = Extract<Channel, {kind: 'api'}>;
export type SlackChannel = Extract<Channel, {kind: 'slack'}>;
export type GmailChannel = Extract<Channel, {kind: 'gmail'}>;
export type TelegramChannel = Extract<Channel, {kind: 'telegram'}>;
/** Every kind there is, in the order the page lists them. */
export const CHANNEL_KINDS: readonly ChannelKind[] = ['web', 'widget', 'api', 'slack', 'gmail', 'telegram'];
/** Kinds added with a name alone. The others are added by connecting them with their credentials. */
export type AddableKind = Exclude<ChannelKind, 'slack' | 'gmail' | 'telegram'>;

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
  const {title, headerTitle, appearance, welcome, autofocus, allowedOrigins, allowedUsers, answerAddresses, senderName} = changes;
  const config = [title, headerTitle, appearance, welcome, autofocus, allowedOrigins, allowedUsers, answerAddresses, senderName].some(v => v !== undefined)
    ? {title, header_title: headerTitle, appearance, welcome, autofocus, allowed_origins: allowedOrigins, allowed_users: allowedUsers, answer_addresses: answerAddresses, sender_name: senderName} : undefined;
  const body = {name: changes.name, instructions: changes.instructions, enabled: changes.enabled, config};
  return request(one(orgId, channelId), json('PATCH', body), ChannelSchema);
}

/** Pins a channel to a version, or `null` to follow the latest version. */
export const setChannelVersion = (orgId: string, channelId: string, version: number | null) =>
  request(`${one(orgId, channelId)}/version`, json('PUT', {version}), ChannelSchema);

export const createApiKey = (orgId: string, channelId: string, name: string) =>
  request(`${one(orgId, channelId)}/keys`, json('POST', {name}), CreatedKeySchema);

export const deleteApiKey = (orgId: string, channelId: string, keyId: string) =>
  requestNoContent(`${one(orgId, channelId)}/keys/${encodeURIComponent(keyId)}`, {method: 'DELETE'});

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

export type CredentialKey = 'bot_token' | 'signing_secret' | 'app_password';

export const replaceChannelCredentials = (orgId: string, channelId: string, credentials: Partial<Record<CredentialKey, string>>) =>
  request(`${one(orgId, channelId)}/credentials`, json('PUT', credentials), ChannelSchema);
