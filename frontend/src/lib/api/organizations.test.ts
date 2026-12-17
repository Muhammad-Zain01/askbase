import {afterEach, describe, expect, it, vi} from 'vitest';
import {orgBase} from './http';
import {createOrganization, listOrganizations, renameOrganization} from './organizations';

const row = {id: 'o 1', name: 'Acme', role: 'owner', created_at: 'c', updated_at: 'u'};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('orgBase', () => {
  it('encodes the organization id into the path', () => {
    expect(orgBase('o 1')).toBe('/api/v1/orgs/o%201');
  });
});

describe('organizations', () => {
  it('lists them in camelCase', async () => {
    respond(200, [row]);
    expect(await listOrganizations()).toEqual([{id: 'o 1', name: 'Acme', role: 'owner', createdAt: 'c', updatedAt: 'u'}]);
  });

  it('creates an organization with provider and indexing settings', async () => {
    const fetch = respond(201, row);
    const setup = {name: 'Acme', settings: {provider: 'openai' as const, embedding_provider: 'openai' as const, embedding_slot: 'primary' as const, api_key: 'test-key', chat_model: 'openai/gpt-5-mini',
      embedding_model: 'openai/text-embedding-3-small', chunk_size: 750, chunk_overlap: 100}};
    await createOrganization(setup);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs');
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual(setup);
  });

  it('renames one with PATCH', async () => {
    const fetch = respond(200, row);
    await renameOrganization('o 1', 'Acme Inc');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/o%201');
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
  });
});
