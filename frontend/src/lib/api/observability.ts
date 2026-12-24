import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const LangfuseSchema = z
  .object({
    base_url: z.string(),
    public_key: z.string(),
    enabled: z.boolean(),
    include_content: z.boolean(),
    project_name: z.string(),
    last_sent_at: z.string().nullable(),
    last_error: z.string().nullable(),
    last_error_at: z.string().nullable(),
    updated_at: z.string(),
  })
  .transform((row) => ({
    baseUrl: row.base_url,
    publicKey: row.public_key,
    enabled: row.enabled,
    includeContent: row.include_content,
    projectName: row.project_name,
    lastSentAt: row.last_sent_at,
    /** Why the latest trace was not accepted. Cleared by the next one that is. */
    lastError: row.last_error,
    lastErrorAt: row.last_error_at,
    updatedAt: row.updated_at,
  }));

/** An organization's saved Langfuse connection. The secret key never comes back from the server. */
export type LangfuseConnection = z.output<typeof LangfuseSchema>;

export interface LangfuseKeys {
  baseUrl: string;
  publicKey: string;
  /** Empty keeps the saved one, which the server allows only for the same address and public key. */
  secretKey: string;
}

const url = (orgId: string) => `${orgBase(orgId)}/observability`;
const keys = ({baseUrl, publicKey, secretKey}: LangfuseKeys) =>
  ({base_url: baseUrl, public_key: publicKey, ...(secretKey ? {secret_key: secretKey} : {})});

export const getLangfuse = (orgId: string, signal?: AbortSignal) => request(url(orgId), {}, LangfuseSchema.nullable(), signal);

export const saveLangfuse = (orgId: string, values: LangfuseKeys & {enabled: boolean; includeContent: boolean}) =>
  request(url(orgId), json('PUT', {...keys(values), enabled: values.enabled, include_content: values.includeContent}), LangfuseSchema);

/** Checks the keys without saving them and returns the name of their project. */
export const testLangfuse = async (orgId: string, values: LangfuseKeys, signal?: AbortSignal) =>
  (await request(`${url(orgId)}/test`, json('POST', keys(values)), z.object({project_name: z.string()}), signal)).project_name;

export const disconnectLangfuse = (orgId: string) => requestNoContent(url(orgId), {method: 'DELETE'});
