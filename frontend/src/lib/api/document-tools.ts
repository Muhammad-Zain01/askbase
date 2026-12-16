// Connections to services that hold the team's documents, such as Notion and Google Drive.
import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const DocumentToolIdSchema = z.enum(['notion', 'google_drive']);
export type DocumentToolId = z.infer<typeof DocumentToolIdSchema>;

const DocumentToolSchema = z.object({
  id: DocumentToolIdSchema,
  name: z.string(),
  connected: z.boolean(),
  enabled: z.boolean(),
  /** What the saved key belongs to: a workspace name or a service account address. */
  account: z.string().nullable(),
});
export type DocumentTool = z.infer<typeof DocumentToolSchema>;

const ConnectedSchema = z
  .object({account: z.string(), has_documents: z.boolean()})
  .transform((row) => ({account: row.account, hasDocuments: row.has_documents}));
export type Connected = z.output<typeof ConnectedSchema>;

const base = (org: string) => `${orgBase(org)}/document-tools`;

export const getDocumentTools = (org: string, signal?: AbortSignal) => request(base(org), {}, z.array(DocumentToolSchema), signal);

/** Tests a key, then saves it and turns the tool on. Without a key it tests the saved one. */
export const connectDocuments = (org: string, id: DocumentToolId, key?: string) =>
  request(`${base(org)}/${id}`, json('POST', key ? {key} : {}), ConnectedSchema);

export const disableDocuments = (org: string, id: DocumentToolId) => requestNoContent(`${base(org)}/${id}/disable`, {method: 'POST'});

export const disconnectDocuments = (org: string, id: DocumentToolId) => requestNoContent(`${base(org)}/${id}`, {method: 'DELETE'});
