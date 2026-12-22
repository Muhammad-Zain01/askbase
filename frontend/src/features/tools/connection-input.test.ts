import {expect, it} from 'vitest';
import {connectionInput, type ApiRows, requestPreview} from './connection-input';

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
const base = {name: ' Orders ', url: 'https://orders.example.org/x', token: ' ', shared: 'on'};
const api = {...base, description: 'Look up', fields: 'status, eta'};
const rows = (changes: Partial<ApiRows> = {}): ApiRows => ({method: 'GET', parameters: [], headers: [], ...changes});

it('types the parameters and samples of a read, and sends them as a query', () => {
  const input = connectionInput('api', form({...api, key1: 'number', sample1: '12', key2: 'rush', sample2: 'true'}),
    rows({parameters: [{id: 1, type: 'integer', place: 'body'}, {id: 2, type: 'boolean', place: 'query'}]}));
  expect(input).toMatchObject({kind: 'api', method: 'GET', parameters: {number: 'integer', rush: 'boolean'},
    query: ['number', 'rush'], body: [], sample: {number: 12, rush: true}, headers: {}, fields: ['status', 'eta']});
});

it('places each parameter of a write in the path, the query or the body, with no samples', () => {
  const input = connectionInput('api', form({...api, url: 'https://orders.example.org/orders/{number}', key1: 'number', key2: 'title', key3: 'dry',
    header1: 'X-Api-Key', secret1: 'k-1', header2: 'Authorization', secret2: 'Bearer t'}), rows({method: 'POST', headers: [1, 2],
    parameters: [{id: 1, type: 'integer', place: 'body'}, {id: 2, type: 'string', place: 'body'}, {id: 3, type: 'string', place: 'query'}]}));
  expect(input).toMatchObject({method: 'POST', query: ['dry'], body: ['title'], sample: {}, headers: {'X-Api-Key': 'k-1', Authorization: 'Bearer t'}});
});

it('never sends a body with a method that has none', () => {
  const input = connectionInput('api', form({...api, key1: 'number'}), rows({method: 'DELETE', parameters: [{id: 1, type: 'integer', place: 'body'}]}));
  expect(input).toMatchObject({query: ['number'], body: []});
});

it('takes no true or false parameter for a write', () => {
  expect(() => connectionInput('api', form({...api, key1: 'force'}), rows({method: 'DELETE', parameters: [{id: 1, type: 'boolean', place: 'query'}]}))).toThrow('no true or false');
});

it.each([
  [{key1: '1bad', sample1: 'x'}, {}, 'parameter names'],
  [{key1: 'number', sample1: 'x'}, {}, 'sample value'],
  [{key1: 'number', sample1: '1', fields: 'status, status'}, {}, 'field names'],
  [{key1: 'number', sample1: '1', url: 'https://orders.example.org/{other}'}, {}, 'parameter for {other}'],
  [{key1: 'number', sample1: '1', header1: 'X-Key', secret1: 'a', header2: 'x-key', secret2: 'b'}, {headers: [1, 2]}, 'each header once'],
])('refuses a bad Custom API form %#', (extra, changes, message) => {
  expect(() => connectionInput('api', form({...api, ...extra}), rows({parameters: [{id: 1, type: 'integer', place: 'query'}], ...changes}))).toThrow(message);
});

it.each(['GET', 'POST', 'DELETE'] as const)('uses the connection name for %s when guidance is blank', method => {
  const input = connectionInput('api', form({...api, description: '   '}), rows({method}));
  expect(input).toMatchObject({description: expect.stringContaining('Orders')});
  expect(input).toMatchObject({description: expect.not.stringContaining('https')});
  expect(connectionInput('api', form(api), rows({method}))).toMatchObject({description: 'Look up'});
});

it.each(['', 'a,b,', 'nested.name', 'a'.repeat(41), Array.from({length: 21}, (_, i) => 'a' + i).join(',')])('rejects invalid response fields %s', fields => {
  expect(() => connectionInput('api', form({...api, fields}), rows())).toThrow('field names');
});

it('previews where each named parameter is sent', () => {
  const row = (id: number, name: string, place: 'body' | 'query', type: 'string' | 'integer' = 'string') => ({id, name, place, type});
  expect(requestPreview('POST', 'https://api.test/teams/{team}/people',
    [row(1, 'team', 'body'), row(2, 'email', 'body'), row(3, 'age', 'body', 'integer'), row(4, 'source', 'query'), row(5, '', 'body')],
  )).toBe('POST https://api.test/teams/{team}/people?source=<source>\n\n{\n  "email": "<email>",\n  "age": <age>\n}');
  expect(requestPreview('GET', 'https://api.test/orders', [row(1, 'number', 'body')])).toBe('GET https://api.test/orders?number=<number>');
  expect(requestPreview('POST', 'https://api.test', [row(1, '', 'body')])).toBeNull();
});

it('nests a dotted body name, and refuses one that has no place in the body', () => {
  const row = (id: number, name: string) => ({id, name, place: 'body' as const, type: 'string' as const});
  expect(requestPreview('POST', 'https://api.test/people', [row(1, 'name.firstName'), row(2, 'name.lastName')]))
    .toBe('POST https://api.test/people\n\n{\n  "name": {\n    "firstName": "<name.firstName>",\n    "lastName": "<name.lastName>"\n  }\n}');
  const post = (parameters: ApiRows['parameters']) => rows({method: 'POST', parameters});
  const body = {id: 1, type: 'string' as const, place: 'body' as const};
  expect(() => connectionInput('api', form({...api, key1: 'name.firstName'}), post([{...body, place: 'query'}]))).toThrow(/dot/);
  expect(() => connectionInput('api', form({...api, key1: 'name', key2: 'name.firstName'}), post([body, {...body, id: 2}]))).toThrow(/both/);
});

it('marks a query or body parameter optional, and never a path one', () => {
  const input = connectionInput('api', form({...api, url: 'https://orders.example.org/x/{id}', key1: 'id', key2: 'city'}),
    rows({method: 'POST', parameters: [{id: 1, type: 'string', place: 'body', optional: true}, {id: 2, type: 'string', place: 'body', optional: true}]}));
  expect(input).toMatchObject({optional: ['city']});
});
