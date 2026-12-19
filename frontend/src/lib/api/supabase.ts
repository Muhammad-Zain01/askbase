import {z} from 'zod';
import {json, request, requestNoContent} from './http';
import {connectors} from './tools';

const scalar = z.union([z.string(), z.number(), z.boolean()]);
const column = z.object({
  name: z.string(), type: z.string(), format: z.string(), choices: z.array(z.string()),
  input: z.boolean(), output: z.boolean(), filter: z.boolean(), required: z.boolean(),
  unique: z.boolean(), nullable: z.boolean(), generated: z.boolean(), default: z.boolean(),
});
export const actions = ['select', 'count', 'insert', 'update', 'rpc'] as const;
const object = z.object({
  name: z.string(), id: z.string(), kind: z.enum(['table', 'view', 'function']), action: z.enum(actions),
  revision: z.string(), public: z.boolean(), columns: z.array(column).max(128),
});
const page = z.object({objects: z.array(object).max(100), total: z.number(), revision: z.string(),
  new: z.array(z.string()), offline: z.boolean(), checked: z.number()});
const spec = z.object({
  label: z.string(), guidance: z.string(), target: object, fields: z.array(z.string()), order: z.string().nullable(),
  limit: z.number(), members: z.boolean(), channels: z.array(z.string()), public_review: z.boolean(),
  mappings: z.array(z.object({name: z.string(), op: z.string(), parameter: z.string().nullable(),
    fixed: scalar.nullable(), required: z.boolean()})),
});
const saved = z.object({name: z.string(), revision: z.string()});
const preview = z.union([
  z.object({preview: z.literal(true), values: z.record(z.string(), scalar), filters: z.array(z.object({name: z.string(), op: z.string(), value: scalar}))}),
  z.object({status: z.literal('completed'), rows: z.array(z.record(z.string(), scalar.nullable())), more: z.boolean()}),
]);
export type Target = z.infer<typeof object>;
export type Spec = z.infer<typeof spec>;
export type Value = z.infer<typeof scalar>;
const base = (org: string, id: string) => connectors(org) + '/' + encodeURIComponent(id);
const path = (org: string, id: string, name: string) => base(org, id) + '/operations' + (name ? '/' + encodeURIComponent(name) : '');
export const restrict = (org: string, id: string, revision: string, suspended: boolean, name?: string) =>
  requestNoContent((name ? path(org, id, name) : base(org, id)) + '/access', json('PUT', {revision, suspended}));
export const discover = (org: string, id: string, params: URLSearchParams, signal: AbortSignal) =>
  request(base(org, id) + '/objects?' + params, {}, page, signal);
export const loadSpec = (org: string, id: string, name: string, signal: AbortSignal) =>
  request(path(org, id, name), {}, spec, signal);
export const saveSpec = (org: string, id: string, name: string, revision: string, spec: Spec) =>
  request(path(org, id, name), json(name ? 'PUT' : 'POST', {revision, spec}), saved);
export const testSpec = (org: string, id: string, revision: string, spec: Spec, sample: Record<string, Value>) =>
  request(path(org, id, 'preview'), json('POST', {revision, spec, sample}), preview);
export const deleteSpec = (org: string, id: string, name: string, revision: string) =>
  request(path(org, id, name) + '?revision=' + encodeURIComponent(revision), {method: 'DELETE'}, saved);
