import {type Connector, type ConnectorInput, type Method, type ParameterType} from '@/lib/api/tools';

export type Parameter = {id: number; type: ParameterType; place: 'query' | 'body'};
export const PARAMETER_TYPES: ParameterType[] = ['string', 'integer', 'number', 'boolean'];
export const sendsBody = (method: Method) => method === 'POST' || method === 'PUT' || method === 'PATCH';

const NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

export interface ApiRows {
  method: Method;
  parameters: Parameter[];
  headers: number[];
}

/** What the connect form sends: the typed fields of a connection, checked here before the service is tested. */
export function connectionInput(kind: Connector['kind'], form: FormData, {method, parameters: rows, headers: headerRows}: ApiRows): ConnectorInput {
  const read = (key: string) => String(form.get(key) ?? '').trim();
  const base = {name: read('name'), url: read('url'), shared: form.has('shared')};
  const headers = secretHeaders(form, headerRows);
  if (kind === 'mcp') return {...base, kind, token: read('token') || undefined, ...(headerRows.length && {headers})};
  const parameters: Record<string, ParameterType> = {};
  const sample: Record<string, number | boolean | string> = {};
  const query: string[] = [];
  const body: string[] = [];
  for (const {id, type, place} of rows) {
    const key = read('key' + id);
    if (!NAME.test(key) || Object.hasOwn(parameters, key)) throw new Error('Use unique parameter names starting with a letter.');
    // A yes or no is never a word the user wrote, so the assistant would be choosing it alone.
    if (type === 'boolean' && method !== 'GET') throw new Error('A write takes no true or false parameter. Use text or a number for ' + key + '.');
    parameters[key] = type;
    if (!base.url.includes(`{${key}}`)) (place === 'body' && sendsBody(method) ? body : query).push(key);
    // Only a read is tried while connecting, so only a read takes test values.
    if (method !== 'GET') continue;
    const value = read('sample' + id);
    if (type === 'boolean' && !['true', 'false'].includes(value)) throw new Error('Enter true or false for ' + key + '.');
    if (!value || (type === 'integer' && !Number.isSafeInteger(Number(value))) || (type === 'number' && !Number.isFinite(Number(value)))) {
      throw new Error('Check the sample value for ' + key + '.');
    }
    sample[key] = type === 'string' ? value : type === 'boolean' ? value === 'true' : Number(value);
  }
  for (const [, key] of base.url.matchAll(/\{([^{}]*)\}/g)) {
    if (!Object.hasOwn(parameters, key!)) throw new Error('Add a parameter for {' + key + '} in the URL.');
  }
  const fields = responseFields(read('fields'));
  // Keep the server's non-empty operation description contract. Never derive guidance from the URL or credentials.
  const description = read('description') || (method === 'GET'
    ? `Look up ${base.name} when the user asks for this information.`
    : `Use ${base.name} (${method}) only when the user explicitly asks for this change.`);
  return {...base, kind, method, parameters, query, body, sample, headers, description, fields};
}

function secretHeaders(form: FormData, rows: number[]) {
  const headers: Record<string, string> = {};
  for (const id of rows) {
    const name = String(form.get('header' + id) ?? '').trim();
    if (Object.keys(headers).some(other => other.toLowerCase() === name.toLowerCase())) throw new Error('Use each header once.');
    headers[name] = String(form.get('secret' + id) ?? '').trim();
  }
  return headers;
}

export function responseFields(value: string) {
  const fields = value.split(',').map((s) => s.trim());
  if (fields.length > 20 || new Set(fields).size !== fields.length || fields.some((key) => !NAME.test(key))) {
    throw new Error('Choose up to 20 unique field names. Start each with a letter and use only letters, numbers and underscores.');
  }
  return fields;
}
