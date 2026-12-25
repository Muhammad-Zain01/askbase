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

/** What a key can reach. Only channel keys exist today; `kind` leaves room for others. */
const AccessSchema = z.object({
  kind: z.literal('channel'), channel_id: z.string(), channel_name: z.string(),
  channel_kind: z.enum(['web', 'widget', 'api', 'vapi', 'slack', 'gmail', 'telegram', 'whatsapp']),
}).transform((row) => ({kind: row.kind, channelId: row.channel_id, channelName: row.channel_name, channelKind: row.channel_kind}));

const KeyEntrySchema = z.object({...fields, access: AccessSchema, revoked_at: z.string().nullable(), revoked_by: PersonSchema.nullable()})
  .transform((row) => ({...common(row), access: row.access, revokedAt: row.revoked_at, revokedBy: row.revoked_by}));

export type ApiKey = z.output<typeof ApiKeySchema>;
/** A key just created. `key` is the only copy there will ever be. */
export type CreatedApiKey = z.output<typeof CreatedKeySchema>;
/** A key on the organization's own page: also what it can reach, and when it was revoked. */
export type KeyEntry = z.output<typeof KeyEntrySchema>;

const ofChannel = (orgId: string, channelId: string) => `${orgBase(orgId)}/channels/${encodeURIComponent(channelId)}/keys`;

/** Every key of the organization in one request, the working ones first. */
export const listKeys = (orgId: string, signal?: AbortSignal) => request(`${orgBase(orgId)}/keys`, {}, z.array(KeyEntrySchema), signal);

export const createApiKey = (orgId: string, channelId: string, name: string) =>
  request(ofChannel(orgId, channelId), json('POST', {name}), CreatedKeySchema);

export const revokeApiKey = (orgId: string, channelId: string, keyId: string) =>
  requestNoContent(`${ofChannel(orgId, channelId)}/${encodeURIComponent(keyId)}`, {method: 'DELETE'});
