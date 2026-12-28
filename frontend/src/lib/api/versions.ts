import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';
import type {WebTool} from './tools';

const WEB_TOOLS = ['search_web', 'search_news', 'scraper', 'map_site', 'crawl_site', 'research_web', 'lookup_company'] as const;

const VersionSchema = z
  .object({
    name: z.string(),
    note: z.string().nullable(),
    number: z.number().int().positive(),
    snapshot: z.number().int().positive(),
    created_at: z.string(),
    point_count: z.number().int().nonnegative(),
    in_use: z.boolean(),
    settings: z.object({
      chat_model: z.string(),
      embedding_model: z.string(),
      chunk_size: z.number().int(),
      chunk_overlap: z.number().int(),
      top_k: z.number().int(),
      instructions: z.string(),
    }),
    tools: z.object({
      knowledge: z.boolean(),
      web: z.array(z.enum(WEB_TOOLS)),
      web_call_limit: z.number().int().positive(),
      operations: z.array(z.object({connector_id: z.string(), connector_name: z.string(), kind: z.enum(['api', 'twenty']), name: z.string(), method: z.string().nullable(), label: z.string().nullish()})),
    }),
  })
  .transform((row) => ({
    name: row.name,
    note: row.note,
    number: row.number,
    /** The version whose Publish made the knowledge this one reads. Versions saved from it share it. */
    snapshot: row.snapshot,
    createdAt: row.created_at,
    passageCount: row.point_count,
    /** True while a channel serves it or a queued or running evaluation targets it: it cannot be deleted. */
    inUse: row.in_use,
    /** What the version answers with. It never changes. */
    settings: {
      chatModel: row.settings.chat_model,
      embeddingModel: row.settings.embedding_model,
      chunkSize: row.settings.chunk_size,
      chunkOverlap: row.settings.chunk_overlap,
      topK: row.settings.top_k,
      instructions: row.settings.instructions,
    },
    /** What this version's published answers may use. Evaluations read the knowledge only. */
    tools: {
      knowledge: row.tools.knowledge,
      web: row.tools.web as WebTool[],
      webCallLimit: row.tools.web_call_limit,
      operations: row.tools.operations.map((item) => ({connectorId: item.connector_id, connectorName: item.connector_name, kind: item.kind, name: item.name, method: item.method, ...(item.label ? {label: item.label} : {})})),
    },
  }));

export type Version = z.output<typeof VersionSchema>;

const base = (orgId: string) => `${orgBase(orgId)}/versions`;

/** Every version still kept, newest first. */
export const listVersions = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, z.array(VersionSchema), signal);

export const MAX_VERSION_NAME = 80;
export const MAX_VERSION_NOTE = 500;

export interface VersionLabels {
  name: string;
  note?: string;
}

/** What Save as new version may change. The embedding model and chunking belong to the saved knowledge. */
export interface VersionAnswerChanges {
  instructions?: string;
  chatModel?: string;
  topK?: number;
}

/** The tools a new version freezes. Web capabilities and operations need an active, reviewed setup in Tools. */
export interface VersionToolChoice {
  knowledge: boolean;
  web: WebTool[];
  /** Web calls per turn. Left out, the source's limit or the one set in Tools applies. */
  webCallLimit?: number;
  operations: {connectorId: string; name: string}[];
}

const toolBody = (tools?: VersionToolChoice) =>
  tools ? {knowledge: tools.knowledge, web: tools.web, web_call_limit: tools.webCallLimit, operations: tools.operations.map((item) => ({connector_id: item.connectorId, name: item.name}))} : undefined;

function create(orgId: string, body: Record<string, unknown>) {
  return request(base(orgId), json('POST', body), VersionSchema);
}

/** Copies the draft into a new version. Channels that follow the latest version serve it at once. */
export const publishVersion = (orgId: string, {name, note}: VersionLabels, tools?: VersionToolChoice) =>
  create(orgId, {name: name.trim(), note: note?.trim() || undefined, tools: toolBody(tools)});

/** Saves a version again under a new name, with other answer settings and the same knowledge. Nothing is copied. */
export const saveVersionAs = (orgId: string, from: number, {name, note}: VersionLabels, changes: VersionAnswerChanges = {}, tools?: VersionToolChoice) => {
  const settings = {instructions: changes.instructions, chat_model: changes.chatModel, top_k: changes.topK};
  const changed = Object.values(settings).some((value) => value !== undefined);
  return create(orgId, {name: name.trim(), note: note?.trim() || undefined, from_version: from, settings: changed ? settings : undefined, tools: toolBody(tools)});
};

/** Changes the tools of a version in place. Sends the tools it had when the page loaded, so a stale page cannot bring back one that was removed. */
export const updateVersionTools = (orgId: string, version: Version, tools: VersionToolChoice) =>
  request(`${base(orgId)}/${version.number}/tools`, json('PUT', {tools: toolBody(tools), replaces: toolBody(version.tools)}), VersionSchema);

/** Renames a version or changes its note. A `null` note clears it. */
export const updateVersion = (orgId: string, number: number, changes: {name?: string; note?: string | null}) =>
  request(`${base(orgId)}/${number}`, json('PATCH', {name: changes.name?.trim(), note: typeof changes.note === 'string' ? changes.note.trim() || null : changes.note}), VersionSchema);

export const deleteVersion = (orgId: string, number: number) =>
  requestNoContent(`${base(orgId)}/${number}`, {method: 'DELETE'});
