import {z} from 'zod';
import {METHODS, type Method, type ParameterType} from '@/lib/api/tools';
import {destination, PARAMETER_TYPES, readParameters, responseFields, secretHeaders, sendsBody, type ApiRows, type Parameter} from './connection-input';

/** A Custom API as JSON mode shows it. Secret headers are names only: their values never leave the form. */
export interface Draft {
  name: string;
  description: string;
  method: Method;
  url: string;
  headers: string[];
  parameters: (Omit<Parameter, 'id'> & {name: string; sample: string})[];
  fields: string[];
}

const EXAMPLE = `{
  "name": "Order status",
  "description": "Look up an order by its number",
  "method": "GET",
  "url": "https://api.example.com/orders/{number}",
  "headers": ["Authorization"],
  "parameters": [
    {"name": "number", "type": "integer", "in": "path", "required": true, "test_value": 1042}
  ],
  "response_fields": ["status", "expected_delivery"]
}`;

/** Copied into any AI assistant together with a service's documentation. */
export const JSON_PROMPT = `Turn the API documentation at the end into one JSON object that describes a single request. Reply with the JSON only.

Use exactly this shape:
${EXAMPLE}

Rules:
- name: a short name, up to 48 letters, numbers and spaces.
- description: one sentence that says when to use it.
- method: GET, POST, PUT, PATCH or DELETE.
- url: the full https address without a ?query. Write a value in the path as {name}, as a whole part of the path.
- headers: the names of the headers that carry a key or token. Never write their values.
- parameters: up to 12 values the user gives. type is string, integer, number or boolean (boolean only with GET). in is path, query or body (body only with POST, PUT or PATCH). In a body, a dot goes inside an object: customer.email.
- required: false when the request works without it.
- test_value: a realistic example, only with GET.
- response_fields: up to 20 top-level names in the reply that are useful in an answer. They must hold text, numbers or true/false.

API documentation:
`;

const text = (label: string, max: number) => z.string(`"${label}" must be text.`).trim().max(max, `"${label}" can have up to ${max} characters.`);
const list = (label: string) => `"${label}" must be a list in [ ].`;
const HEADERS = '"headers" takes names only, such as ["Authorization"]. You enter each secret value in the form.';

const Schema = z.strictObject({
  name: text('name', 48).default(''),
  description: text('description', 400).default(''),
  method: z.preprocess((value) => typeof value === 'string' ? value.trim().toUpperCase() : value,
    z.enum(METHODS, `"method" must be ${METHODS.join(', ')}.`)).default('GET'),
  url: text('url', 1000).default(''),
  headers: z.array(z.string(HEADERS).regex(/^[A-Za-z][A-Za-z0-9-]{0,39}$/, HEADERS), HEADERS).max(5, 'Use up to 5 headers.').default([]),
  parameters: z.array(z.strictObject({
    name: text('name', 40),
    type: z.enum(PARAMETER_TYPES, `A parameter's "type" must be ${PARAMETER_TYPES.join(', ')}.`).default('string'),
    in: z.enum(['path', 'query', 'body'], 'A parameter\'s "in" must be path, query or body.').optional(),
    required: z.boolean('"required" must be true or false.').default(true),
    test_value: z.union([z.string(), z.number(), z.boolean()], '"test_value" must be text, a number, true or false.').optional(),
  }, 'Each parameter must be an object in { }.'), list('parameters')).max(12, 'Use up to 12 parameters.').default([]),
  response_fields: z.array(z.string(list('response_fields')).trim(), list('response_fields')).default([]),
}, 'Paste one JSON object in { }.');

export const isBlank = ({name, description, url, headers, parameters, fields}: Draft) =>
  !name && !description && !url && !headers.length && !parameters.length && !fields.length;

/** The form as it stands, finished or not. Rows without a name yet are left out. */
export function draftOf(form: FormData, {method, parameters, headers}: ApiRows): Draft {
  const read = (key: string) => String(form.get(key) ?? '').trim();
  return {
    name: read('name'), description: read('description'), method, url: read('url'),
    headers: headers.map((id) => read('header' + id)).filter(Boolean),
    parameters: parameters.map(({id, ...row}) => ({...row, name: read('key' + id), sample: read('sample' + id)})).filter(({name}) => name),
    fields: read('fields').split(',').map((field) => field.trim()).filter(Boolean),
  };
}

/** A test value keeps its JSON type when the text is a plain one, so 1042 is a number and 0042 stays text. */
function testValue(type: ParameterType, sample: string) {
  if (type === 'boolean' && (sample === 'true' || sample === 'false')) return sample === 'true';
  if ((type === 'integer' || type === 'number') && String(Number(sample)) === sample && Number.isFinite(Number(sample))) return Number(sample);
  return sample;
}

export function toJson({name, description, method, url, headers, parameters, fields}: Draft): string {
  return JSON.stringify({
    name, description, method, url, headers,
    parameters: parameters.map((row) => {
      const target = destination(url, row.name, row.place, method);
      return {
        name: row.name, type: row.type, in: target, required: target === 'path' || !row.optional,
        ...(method === 'GET' && row.sample ? {test_value: testValue(row.type, row.sample)} : {}),
      };
    }),
    response_fields: fields,
  }, null, 2);
}

function parsed(source: string): unknown {
  // An AI often wraps its answer in a code fence or a sentence.
  const start = source.indexOf('{');
  if (start < 0) throw new Error('Paste one JSON object in { }.');
  try {
    return JSON.parse(source.slice(start, source.lastIndexOf('}') + 1));
  } catch {
    throw new Error('This is not valid JSON. Check for a missing quote, comma or bracket.');
  }
}

/**
 * Reads pasted JSON with the form's own rules. A part that is only missing (a URL, a test value) is allowed, because
 * the form asks for it on its step. A part that is wrong throws a message to show beside the JSON.
 */
export function fromJson(source: string): Draft {
  const result = Schema.safeParse(parsed(source));
  if (!result.success) {
    const issue = result.error.issues[0]!;
    throw new Error(issue.code === 'unrecognized_keys' ? `Remove "${issue.keys[0]}". It is not a setting here.` : issue.message);
  }
  const {response_fields: fields, parameters, ...data} = result.data;
  const {method, url} = data;
  const form = new FormData();
  parameters.forEach(({name}, index) => form.set('key' + index, name));
  data.headers.forEach((name, index) => form.set('header' + index, name));
  const rows = parameters.map(({name, type, in: target, required, test_value: sample}) => {
    const inPath = url.includes(`{${name}}`);
    if (target === 'path' && !inPath) throw new Error(`Write {${name}} in the "url", or change where "${name}" goes.`);
    if (target === 'body' && !inPath && !sendsBody(method)) throw new Error(`${method} sends no body. Use "in": "query" for "${name}".`);
    return {
      name, type, place: target === 'body' || (target !== 'query' && sendsBody(method)) ? 'body' as const : 'query' as const,
      optional: !required && !inPath, sample: method === 'GET' ? String(sample ?? '') : '',
    };
  });
  readParameters(form, url, method, rows.map((row, id) => ({...row, id})), false);
  secretHeaders(form, data.headers.map((_, id) => id));
  if (fields.length) responseFields(fields.join(','));
  return {...data, parameters: rows, fields};
}
