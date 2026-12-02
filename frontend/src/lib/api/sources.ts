import {z} from 'zod';
import {json, request, requestNoContent} from './http';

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
  url: string;
  mode: WebsiteSource['mode'];
  page_limit: number;
  discovery_id?: string;
  selected_urls?: string[];
};

export const isWebsiteActive = (source: WebsiteSource) => source.status === 'queued' || source.status === 'crawling';

const base = '/api/sources/websites';
const path = (id: string) => `${base}/${encodeURIComponent(id)}`;
export const listWebsites = (signal?: AbortSignal) => request(base, {}, z.array(websiteSchema), signal);
export const getWebsite = (id: string, signal?: AbortSignal) => request(path(id), {}, detailSchema, signal);
export const getWebsitePageContent = (id: string, pageId: string, signal?: AbortSignal) =>
  request(`${path(id)}/pages/${encodeURIComponent(pageId)}/content`, {}, pageContentSchema, signal);
export const addWebsites = (websites: WebsiteInput[]) => request(base, json('POST', {websites}), z.object({source_ids: z.array(z.string())}));
export const discoverWebsite = (url: string, page_limit: number) =>
  request(`${base}/discoveries`, json('POST', {url, page_limit}), z.object({discovery_id: z.string()}));
export const getWebsiteDiscovery = (id: string, signal?: AbortSignal) =>
  request(`${base}/discoveries/${encodeURIComponent(id)}`, {}, discoverySchema, signal);
export const retryWebsite = (id: string) => requestNoContent(`${path(id)}/retry`, {method: 'POST'});
export const deleteWebsite = (id: string) => requestNoContent(path(id), {method: 'DELETE'});
export const deleteWebsitePage = (id: string, pageId: string) =>
  requestNoContent(`${path(id)}/pages/${encodeURIComponent(pageId)}`, {method: 'DELETE'});
