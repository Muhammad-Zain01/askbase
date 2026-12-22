import {expect, it} from 'vitest';
import {draftOf, fromJson, isBlank, JSON_PROMPT, toJson, type Draft} from './connection-json';

const read: Draft = {
  name: 'Order status', description: 'Look up an order', method: 'GET', url: 'https://api.example.com/orders/{number}', headers: ['Authorization'],
  parameters: [
    {name: 'number', type: 'integer', place: 'query', optional: false, sample: '1042'},
    {name: 'region', type: 'string', place: 'query', optional: true, sample: '0042'},
  ],
  fields: ['status', 'eta'],
};
const write: Draft = {
  ...read, method: 'POST', url: 'https://api.example.com/people',
  parameters: [
    {name: 'name.firstName', type: 'string', place: 'body', optional: false, sample: ''},
    {name: 'source', type: 'string', place: 'query', optional: true, sample: ''},
  ],
};

it.each([read, write, {...read, fields: ['*'], parameters: [], url: 'https://api.example.com/x'}])('keeps every setting from the form to JSON and back %#', (draft) => {
  expect(fromJson(toJson(draft))).toEqual(draft);
});

it('says where each value goes and keeps the type of a test value', () => {
  expect(JSON.parse(toJson(read)).parameters).toEqual([
    {name: 'number', type: 'integer', in: 'path', required: true, test_value: 1042},
    {name: 'region', type: 'string', in: 'query', required: false, test_value: '0042'},
  ]);
});

it('reads the form without its secrets, and leaves out unnamed rows', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({name: ' Orders ', url: 'https://api.example.com/x', header1: 'Authorization', secret1: 'Bearer private-sentinel',
    key1: 'city', sample1: 'Oslo', key2: '', fields: 'status, eta'})) form.set(key, value);
  const draft = draftOf(form, {method: 'GET', headers: [1, 2], parameters: [{id: 1, type: 'string', place: 'query'}, {id: 2, type: 'string', place: 'query'}]});
  expect(draft).toMatchObject({name: 'Orders', headers: ['Authorization'], parameters: [{name: 'city', sample: 'Oslo'}], fields: ['status', 'eta']});
  expect(toJson(draft)).not.toContain('private-sentinel');
  expect(isBlank(draft)).toBe(false);
  expect(isBlank(draftOf(new FormData(), {method: 'GET', headers: [], parameters: []}))).toBe(true);
});

it('accepts the prompt’s own example, and an answer inside a code fence', () => {
  const example = JSON_PROMPT.slice(JSON_PROMPT.indexOf('{\n'), JSON_PROMPT.indexOf('\n}') + 2);
  expect(fromJson(example)).toMatchObject({name: 'Order status', parameters: [{name: 'number', sample: '1042'}]});
  expect(fromJson('Here it is:\n```json\n' + example + '\n```\nDone.')).toEqual(fromJson(example));
});

it('fills in what is left out, so the form can ask for it', () => {
  expect(fromJson('{"method": "post", "parameters": [{"name": "email"}]}')).toEqual({
    name: '', description: '', method: 'POST', url: '', headers: [], fields: [],
    parameters: [{name: 'email', type: 'string', place: 'body', optional: false, sample: ''}],
  });
});

const parameter = (value: object, rest: object = {}) => JSON.stringify({url: 'https://api.example.com/x', parameters: [value], ...rest});
it.each([
  ['hello', 'one JSON object'],
  ['{"name": "Orders",}', 'not valid JSON'],
  ['{"name": "Orders"', 'not valid JSON'],
  ['{"openapi": "3.0"}', 'Remove "openapi"'],
  ['{"method": "FETCH"}', '"method" must be'],
  ['{"headers": {"Authorization": "Bearer private-sentinel"}}', 'names only'],
  ['{"headers": ["Authorization: Bearer private-sentinel"]}', 'names only'],
  ['{"headers": ["X-Key", "x-key"]}', 'each header once'],
  ['{"response_fields": ["a.b"]}', 'field names'],
  ['{"response_fields": "status"}', '"response_fields" must be a list'],
  ['{"url": "https://api.example.com/{id}"}', 'parameter for {id}'],
  [parameter({name: 'id', in: 'path'}), 'Write {id} in the "url"'],
  [parameter({name: 'id', in: 'body'}), 'GET sends no body'],
  [parameter({name: 'id', type: 'date'}), '"type" must be'],
  [parameter({name: '1id'}), 'parameter names'],
  [parameter({name: 'ok', type: 'boolean'}, {method: 'POST'}), 'no true or false'],
])('explains what is wrong with %s', (source, message) => {
  expect(() => fromJson(source)).toThrow(message);
  expect(() => fromJson(source)).not.toThrow('private-sentinel');
});
