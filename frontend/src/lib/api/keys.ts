import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

/** Limit from backend/app/schemas/channels.py. */
export const MAX_KEY_NAME = 80;

/** Who created or revoked a key. `member` is false once they left the organization. */
const PersonSchema = z.object({email: z.string(), member: z.boolean()});
export type KeyPerson = z.output<typeof PersonSchema>;

const fields = {
  id: z.string(), name: z.string(), prefix: z.string(), created_at: z.string(),
  // Null for a key made before these were recorded.
  created_by: PersonSchema.nullable(), last_used_at: z.string().nullable(),
};
type KeyRow = z.output<z.ZodObject<typeof fields>>;
const common = (row: KeyRow) => ({
  id: row.id, name: row.name, prefix: row.prefix, createdAt: row.created_at, createdBy: row.created_by, lastUsedAt: row.last_used_at,
});

export const ApiKeySchema = z.object(fields).transform(common);
const CreatedKeySchema = z.object({...fields, key: z.string()}).transform((row) => ({...common(row), key: row.key}));
const CreatedAgentKeySchema = z.object({...fields, key: z.string(), address: z.string().nullable()})
  .transform((row) => ({...common(row), key: row.key, address: row.address}));

/** What an agent's key can be given. Keep in step with `Permission` in backend/app/schemas/keys.py. */
export const KEY_PERMISSIONS = ['dashboard.read', 'usage.read', 'knowledge.read', 'assistant.read', 'evaluations.read', 'conversations.read',
  'knowledge.write', 'assistant.write', 'evaluations.run', 'versions.publish', 'channels.manage', 'knowledge.delete'] as const;
export type KeyPermission = (typeof KEY_PERMISSIONS)[number];
export const KEY_DAYS = [30, 90, 365] as const;
export type KeyDays = (typeof KEY_DAYS)[number];

const ChannelAccessSchema = z.object({
  kind: z.literal('channel'), channel_id: z.string(), channel_name: z.string(),
  channel_kind: z.enum(['web', 'widget', 'api', 'vapi', 'slack', 'gmail', 'telegram', 'whatsapp']),
}).transform((row) => ({kind: row.kind, channelId: row.channel_id, channelName: row.channel_name, channelKind: row.channel_kind}));
/** An agent's key. It is `stopped` while the person who made it no longer manages the organization. */
const AgentAccessSchema = z.object({
  kind: z.literal('workspace'), permissions: z.array(z.enum(KEY_PERMISSIONS)), expires_at: z.string(), status: z.enum(['active', 'expired', 'stopped']),
}).transform((row) => ({kind: row.kind, permissions: row.permissions, expiresAt: row.expires_at, status: row.status}));
/** What a key can reach: one channel, or parts of the workspace. */
const AccessSchema = z.union([ChannelAccessSchema, AgentAccessSchema]);

const KeyEntrySchema = z.object({...fields, access: AccessSchema, revoked_at: z.string().nullable(), revoked_by: PersonSchema.nullable()})
  .transform((row) => ({...common(row), access: row.access, revokedAt: row.revoked_at, revokedBy: row.revoked_by}));

export type ApiKey = z.output<typeof ApiKeySchema>;
/** A key just created. `key` is the only copy there will ever be. */
export type CreatedApiKey = z.output<typeof CreatedKeySchema>;
/** Also where the agent connects, when the installation knows its public address. */
export type CreatedAgentKey = z.output<typeof CreatedAgentKeySchema>;
/** A key on the organization's own page: also what it can reach, and when it was revoked. */
export type KeyEntry = z.output<typeof KeyEntrySchema>;

const KeyChangeSchema = z.object({
  id: z.string(), tool: z.string(), target: z.string(), status: z.enum(['started', 'done', 'failed']), created_at: z.string(),
}).transform((row) => ({id: row.id, tool: row.tool, target: row.target, status: row.status, createdAt: row.created_at}));
/** One change an agent made. `started` means that nobody knows how it ended. */
export type KeyChange = z.output<typeof KeyChangeSchema>;

const ofChannel = (orgId: string, channelId: string) => `${orgBase(orgId)}/channels/${encodeURIComponent(channelId)}/keys`;

/** Every key of the organization in one request, the working ones first. */
export const listKeys = (orgId: string, signal?: AbortSignal) => request(`${orgBase(orgId)}/keys`, {}, z.array(KeyEntrySchema), signal);

export const listKeyChanges = (orgId: string, keyId: string, signal?: AbortSignal) =>
  request(`${orgBase(orgId)}/keys/${encodeURIComponent(keyId)}/changes`, {}, z.array(KeyChangeSchema), signal);

export const createApiKey = (orgId: string, channelId: string, name: string) =>
  request(ofChannel(orgId, channelId), json('POST', {name}), CreatedKeySchema);

/** A key for an agent. Only an owner may create one, and confirms it with their password. */
export const createWorkspaceKey = (orgId: string, key: {name: string; permissions: KeyPermission[]; days: KeyDays; password: string}) =>
  request(`${orgBase(orgId)}/keys`, json('POST', {name: key.name, permissions: key.permissions, expires_in_days: key.days, password: key.password}), CreatedAgentKeySchema);

/** Without a channel it is an agent's key. */
export const revokeApiKey = (orgId: string, channelId: string | null, keyId: string) =>
  requestNoContent(`${channelId === null ? `${orgBase(orgId)}/keys` : ofChannel(orgId, channelId)}/${encodeURIComponent(keyId)}`, {method: 'DELETE'});
