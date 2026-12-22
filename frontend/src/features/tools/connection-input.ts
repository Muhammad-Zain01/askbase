import {type Connector, type ConnectorInput, type Method, type ParameterType} from '@/lib/api/tools';

export type Parameter = {id: number; type: ParameterType; place: 'query' | 'body'; optional?: boolean};
export const PARAMETER_TYPES: ParameterType[] = ['string', 'integer', 'number', 'boolean'];
export const sendsBody = (method: Method) => method === 'POST' || method === 'PUT' || method === 'PATCH';

const NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
/** A body parameter may name a place inside an object, such as name.firstName. */
const BODY_NAME = /^(?=.{1,40}$)[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)*$/;

/** A method change keeps every row valid for the new method. */
export function rowsFor(rows: Parameter[], from: Method, to: Method): Parameter[] {
  return rows.map((row) => ({
    ...row,
    type: to !== 'GET' && row.type === 'boolean' ? 'string' : row.type,
    // A row added before the method could send a body starts in the body once it can.
    place: !sendsBody(from) && sendsBody(to) ? 'body' : row.place,
  }));
}

export const nextId = (ids: number[]) => (ids.length ? Math.max(...ids) : 0) + 1;

/** Where a parameter's value goes. A name written as {braces} in the URL always wins. */
export function destination(url: string, name: string, place: Parameter['place'], method: Method): 'path' | 'query' | 'body' {
  if (url.includes(`{${name}}`)) return 'path';
  return place === 'body' && sendsBody(method) ? 'body' : 'query';
}

/** The request as the service receives it, with each value shown as <name>. Null until a parameter is named. */
export function requestPreview(method: Method, url: string, parameters: (Parameter & {name: string})[]) {
  const named = parameters.filter(({name}) => BODY_NAME.test(name));
  if (!named.length) return null;
  const at = (target: string) => named.filter(({name, place}) => destination(url, name, place, method) === target);
  const query = at('query').map(({name}) => `${name}=<${name}>`).join('&');
  const line = `${method} ${url || 'https://…'}${query ? '?' + query : ''}`;
  const sent = at('body');
  if (!sent.length) return line;
  let body = JSON.stringify(nest(sent.map(({name}) => name)), null, 2);
  // A number is sent without quotes.
  for (const {name, type} of sent) if (type !== 'string') body = body.replace(`"<${name}>"`, `<${name}>`);
  return `${line}\n\n${body}`;
}

type Body = {[key: string]: string | Body};

/** name.firstName goes inside a name object, as the server sends it. */
function nest(names: string[]): Body {
  const body: Body = {};
  for (const name of names) {
    const parts = name.split('.');
    const last = parts.pop()!;
    let target = body;
    for (const part of parts) {
      if (typeof target[part] !== 'object') target[part] = {};
      target = target[part] as Body;
    }
    target[last] = `<${name}>`;
  }
  return body;
}

export interface ApiRows {
  method: Method;
  parameters: Parameter[];
  headers: number[];
}

/** The parameter rows as sent, checked so a mistake shows on the step that holds it. */
export function readParameters(form: FormData, url: string, method: Method, rows: Parameter[], samples = true) {
  const read = (key: string) => String(form.get(key) ?? '').trim();
  const parameters: Record<string, ParameterType> = {};
  const sample: Record<string, number | boolean | string> = {};
  const query: string[] = [];
  const body: string[] = [];
  const optional: string[] = [];
  for (const row of rows) {
    const {id, type, place} = row;
    const key = read('key' + id);
    if (!BODY_NAME.test(key) || Object.hasOwn(parameters, key)) throw new Error('Use unique parameter names starting with a letter.');
    // A yes or no is never a word the user wrote, so the assistant would be choosing it alone.
    if (type === 'boolean' && method !== 'GET') throw new Error('A write takes no true or false parameter. Use text or a number for ' + key + '.');
    parameters[key] = type;
    const target = destination(url, key, place, method);
    if (key.includes('.') && target !== 'body') throw new Error('Only a body parameter can use a dot: ' + key + '.');
    if (target !== 'path') (target === 'body' ? body : query).push(key);
    // The URL needs its path values, so those stay required.
    if (row.optional && target !== 'path') optional.push(key);
    // Only a read is tried while connecting, so only a read takes test values.
    if (method !== 'GET' || !samples) continue;
    const value = read('sample' + id);
    if (!value && optional.includes(key)) continue;
    if (type === 'boolean' && !['true', 'false'].includes(value)) throw new Error('Enter true or false for ' + key + '.');
    if (!value || (type === 'integer' && !Number.isSafeInteger(Number(value))) || (type === 'number' && !Number.isFinite(Number(value)))) {
      throw new Error('Check the sample value for ' + key + '.');
    }
    sample[key] = type === 'string' ? value : type === 'boolean' ? value === 'true' : Number(value);
  }
  for (const [, key] of url.matchAll(/\{([^{}]*)\}/g)) {
    if (!Object.hasOwn(parameters, key!)) throw new Error('Add a parameter for {' + key + '} in the URL.');
  }
  if (body.some((name) => body.some((other) => other.startsWith(name + '.')))) {
    throw new Error('A name cannot be both a value and an object, such as name and name.firstName.');
  }
  return {parameters, query, body, sample, ...(optional.length ? {optional} : {})};
}

/** What the connect form sends: the typed fields of a connection, checked here before the service is tested. */
export function connectionInput(kind: Connector['kind'], form: FormData, {method, parameters: rows, headers: headerRows}: ApiRows): ConnectorInput {
  const read = (key: string) => String(form.get(key) ?? '').trim();
  const base = {name: read('name'), url: read('url'), shared: form.has('shared')};
  const headers = secretHeaders(form, headerRows);
  const request = readParameters(form, base.url, method, rows);
  const fields = responseFields(read('fields'));
  // Keep the server's non-empty operation description contract. Never derive guidance from the URL or credentials.
  const description = read('description') || (method === 'GET'
    ? `Look up ${base.name} when the user asks for this information.`
    : `Use ${base.name} (${method}) only when the user explicitly asks for this change.`);
  return {...base, kind, method, ...request, headers, description, fields};
}

export function secretHeaders(form: FormData, rows: number[]) {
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
  // * alone shares the whole reply.
  if (fields.length === 1 && fields[0] === '*') return fields;
  if (fields.length > 20 || new Set(fields).size !== fields.length || fields.some((key) => !NAME.test(key))) {
    throw new Error('Choose up to 20 unique field names. Start each with a letter and use only letters, numbers and underscores, or use * on its own for the whole reply.');
  }
  return fields;
}
