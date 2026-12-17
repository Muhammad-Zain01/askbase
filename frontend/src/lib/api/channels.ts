import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

/** Limits from backend/app/schemas/channels.py. */
export const MAX_ORIGINS = 20;
export const MAX_KEY_NAME = 80;
export const MAX_ALLOWED_USERS = 50;
/** A Slack member id: "U" or "W" and capital letters or digits. */
export const SLACK_USER = /^[UW][A-Z0-9]{8,14}$/;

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
  enabled: z.boolean(),
  status: z.enum(['off', 'setup', 'attention', 'connected']),
  updated_at: z.string().nullable(),
  // The last failure of a test or a reply, while the channel needs attention.
  error: z.string().nullable(),
  // The pinned release, or null while the channel follows the latest. `release` is the one it serves now.
  release_pin: z.number().int().positive().nullable(),
  release: z.number().int().positive().nullable(),
};

const ChannelSchema = z
  .discriminatedUnion('kind', [
    z.object({kind: z.literal('web'), ...common, config: z.object({allowed_origins: z.array(z.string())})}),
    // The response API's keys come with its row, so opening its drawer needs no request.
    z.object({kind: z.literal('api'), ...common, config: z.object({}), keys: z.array(ApiKeySchema)}),
    // Slack's event URL is null until it is connected and while the installation has no public address.
    z.object({kind: z.literal('slack'), ...common, config: z.object({allowed_users: z.array(z.string())}), webhook_url: z.string().nullable()}),
  ])
  .transform((row) => {
    const shared = {enabled: row.enabled, status: row.status, updatedAt: row.updated_at, error: row.error, releasePin: row.release_pin, release: row.release};
    if (row.kind === 'web') return {kind: row.kind, ...shared, allowedOrigins: row.config.allowed_origins};
    if (row.kind === 'api') return {kind: row.kind, ...shared, keys: row.keys};
    return {kind: row.kind, ...shared, allowedUsers: row.config.allowed_users, webhookUrl: row.webhook_url};
  });

export type Channel = z.output<typeof ChannelSchema>;
export type ChannelKind = Channel['kind'];
export type WebChannel = Extract<Channel, {kind: 'web'}>;
export type ApiChannel = Extract<Channel, {kind: 'api'}>;
export type SlackChannel = Extract<Channel, {kind: 'slack'}>;

/** What can be changed on one channel: its switch, the websites allowed to embed the widget, or the Slack members it answers. */
export interface ChannelChanges {
  enabled?: boolean;
  allowedOrigins?: string[];
  allowedUsers?: string[];
}

const base = (orgId: string) => `${orgBase(orgId)}/channels`;

export const listChannels = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, z.array(ChannelSchema), signal);

export function updateChannel(orgId: string, kind: ChannelKind, changes: ChannelChanges): Promise<Channel> {
  const config = changes.allowedOrigins !== undefined ? {allowed_origins: changes.allowedOrigins}
    : changes.allowedUsers !== undefined ? {allowed_users: changes.allowedUsers} : undefined;
  const body = {enabled: changes.enabled, config};
  return request(`${base(orgId)}/${kind}`, json('PATCH', body), ChannelSchema);
}

/** Pins a channel to a release, or `null` to follow the latest release. */
export const setChannelRelease = (orgId: string, kind: ChannelKind, release: number | null) =>
  request(`${base(orgId)}/${kind}/release`, json('PUT', {release}), ChannelSchema);

export const createApiKey = (orgId: string, name: string) => request(`${base(orgId)}/api/keys`, json('POST', {name}), CreatedKeySchema);

export const deleteApiKey = (orgId: string, keyId: string) => requestNoContent(`${base(orgId)}/api/keys/${encodeURIComponent(keyId)}`, {method: 'DELETE'});

/** Both secrets are write-only: the server stores them encrypted and never returns them. */
export interface SlackConnection {
  botToken: string;
  signingSecret: string;
  allowedUsers: string[];
}

const SlackTestSchema = z.object({team: z.string(), bot: z.string()});
export type SlackIdentity = z.output<typeof SlackTestSchema>;

export const connectSlack = (orgId: string, connection: SlackConnection) =>
  request(`${base(orgId)}/slack`, json('POST', {bot_token: connection.botToken, signing_secret: connection.signingSecret, allowed_users: connection.allowedUsers}), ChannelSchema);

export const disconnectSlack = (orgId: string) => requestNoContent(`${base(orgId)}/slack`, {method: 'DELETE'});

/** Asks Slack who the saved token belongs to. */
export const testSlack = (orgId: string) => request(`${base(orgId)}/slack/test`, {method: 'POST'}, SlackTestSchema);
