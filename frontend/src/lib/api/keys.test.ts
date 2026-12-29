import {afterEach, expect, it, vi} from 'vitest';
import {createApiKey, createWorkspaceKey, getMcpAddress, listKeys, revokeApiKey} from './keys';

const row = {id: 'k1', name: 'Server', prefix: 'ab_12345678', created_at: 't', created_by: {email: 'o@example.com', member: false}, last_used_at: null};
const respond = (status: number, body?: unknown) => {
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}})));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
afterEach(() => vi.unstubAllGlobals());

it('lists every key with what it can reach', async () => {
  const fetch = respond(200, [{...row, access: {kind: 'channel', channel_id: 'a1', channel_name: 'API', channel_kind: 'api'}, revoked_at: 'r', revoked_by: null}]);
  expect(await listKeys('org-1')).toEqual([{
    id: 'k1', name: 'Server', prefix: 'ab_12345678', createdAt: 't', createdBy: {email: 'o@example.com', member: false}, lastUsedAt: null,
    access: {kind: 'channel', channelId: 'a1', channelName: 'API', channelKind: 'api'}, revokedAt: 'r', revokedBy: null,
  }]);
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/keys');
});

it('returns a key once, when it is created, and revokes it by id', async () => {
  let fetch = respond(201, {...row, key: 'ab_12345678secret'});
  expect((await createApiKey('org-1', 'a1', 'Server')).key).toBe('ab_12345678secret');
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/a1/keys');
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({name: 'Server'});
  fetch = respond(204);
  await revokeApiKey('org-1', 'a1', 'k/1');
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/a1/keys/k%2F1');
  expect(fetch.mock.calls[0]![1].method).toBe('DELETE');
});

it('reads, creates and revokes a key for an agent', async () => {
  const access = {kind: 'workspace', permissions: ['dashboard.read'], expires_at: 'e', status: 'expired'};
  respond(200, [{...row, access, revoked_at: null, revoked_by: null}]);
  expect((await listKeys('org-1'))[0]!.access).toEqual({kind: 'workspace', permissions: ['dashboard.read'], expiresAt: 'e', status: 'expired'});
  let fetch = respond(201, {...row, key: 'abw_secret'});
  expect((await createWorkspaceKey('org-1', {name: 'Claude', permissions: ['dashboard.read'], days: 30})).key).toBe('abw_secret');
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/keys');
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({name: 'Claude', permissions: ['dashboard.read'], expires_in_days: 30});
  fetch = respond(201, {...row, key: 'abw_secret'});
  await createWorkspaceKey('org-1', {name: 'Claude', permissions: ['dashboard.read'], days: null});
  expect(JSON.parse(fetch.mock.calls[0]![1].body).expires_in_days).toBeNull();
  fetch = respond(204);
  await revokeApiKey('org-1', null, 'k1');
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/keys/k1');
  fetch = respond(200, {address: null});
  expect(await getMcpAddress('org-1')).toEqual({address: null});
  expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/mcp');
});
