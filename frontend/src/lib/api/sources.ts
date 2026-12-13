import {z} from 'zod';
import {json, orgBase, request, requestNoContent} from './http';

const websiteSchema = z.object({
  id: z.string(),
  url: z.string(),
  mode: z.enum(['single', 'crawl', 'selected']),
  page_limit: z.number(),
  status: z.enum(['queued', 'crawling', 'ready', 'partial', 'failed']),
  truncated: z.boolean(),
  error: z.string().nullable(),
  created_at: z.string(),
  page_count: z.number(),
  indexed_count: z.number(),
  finished_count: z.number(),
});

const pageSchema = z.object({
  id: z.string(),
  url: z.string(),
  resolved_url: z.string().nullable(),
  title: z.string().nullable(),
  status: z.enum(['queued', 'fetching', 'indexing', 'ready', 'failed', 'skipped', 'excluded']),
  chunks: z.number(),
  error: z.string().nullable(),
});

const detailSchema = websiteSchema.extend({pages: z.array(pageSchema)});
const pageContentSchema = z.object({markdown: z.string().nullable()});
const discoverySchema = z.object({
  id: z.string(),
  url: z.string(),
  page_limit: z.number(),
  status: z.enum(['queued', 'running', 'completed', 'failed']),
  error: z.string().nullable(),
  found: z.number(),
  urls: z.array(z.string()),
  truncated: z.boolean(),
});
export type WebsiteSource = z.infer<typeof websiteSchema>;
export type WebsitePage = z.infer<typeof pageSchema>;
export type WebsiteInput = {
  extractor?: string;
  url: string;
  mode: WebsiteSource['mode'];
  page_limit: number;
  discovery_id?: string;
  selected_urls?: string[];
};

export const isWebsiteActive = (source: WebsiteSource) => source.status === 'queued' || source.status === 'crawling';

const base = (orgId: string) => `${orgBase(orgId)}/sources/websites`;
const path = (orgId: string, id: string) => `${base(orgId)}/${encodeURIComponent(id)}`;
export const listWebsites = (orgId: string, signal?: AbortSignal) => request(base(orgId), {}, z.array(websiteSchema), signal);
export const getWebsite = (orgId: string, id: string, signal?: AbortSignal) => request(path(orgId, id), {}, detailSchema, signal);
export const getWebsitePageContent = (orgId: string, id: string, pageId: string, signal?: AbortSignal) =>
  request(`${path(orgId, id)}/pages/${encodeURIComponent(pageId)}/content`, {}, pageContentSchema, signal);
export const getExtractor = (orgId: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/extractor`, {}, z.object({id: z.string(), name: z.string()}).nullable(), signal);
export const addWebsites = (orgId: string, websites: WebsiteInput[]) =>
  request(base(orgId), json('POST', {websites}), z.object({source_ids: z.array(z.string())}));
export const discoverWebsite = (orgId: string, url: string, page_limit: number) =>
  request(`${base(orgId)}/discoveries`, json('POST', {url, page_limit}), z.object({discovery_id: z.string()}));
export const getWebsiteDiscovery = (orgId: string, id: string, signal?: AbortSignal) =>
  request(`${base(orgId)}/discoveries/${encodeURIComponent(id)}`, {}, discoverySchema, signal);
export const retryWebsite = (orgId: string, id: string) => requestNoContent(`${path(orgId, id)}/retry`, {method: 'POST'});
export const deleteWebsite = (orgId: string, id: string) => requestNoContent(path(orgId, id), {method: 'DELETE'});
export const deleteWebsitePage = (orgId: string, id: string, pageId: string) =>
  requestNoContent(`${path(orgId, id)}/pages/${encodeURIComponent(pageId)}`, {method: 'DELETE'});
