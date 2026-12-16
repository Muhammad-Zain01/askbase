import {afterEach, describe, expect, it, vi} from 'vitest';
import {deleteRelease, listReleases, makeReleaseLive, publishRelease} from './releases';

const row = {
  number: 2,
  name: null,
  created_at: 'c',
  point_count: 7,
  live: true,
  settings: {chat_model: 'a/b', embedding_model: 'openai/text-embedding-3-small', chunk_size: 1000, chunk_overlap: 150, search_mode: 'hybrid', top_k: 5},
};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('releases', () => {
  it('lists them in camelCase with the settings each answers with', async () => {
    const fetch = respond(200, [row]);
    expect(await listReleases('org-1')).toEqual([
      {number: 2, name: null, createdAt: 'c', passageCount: 7, live: true, settings: {chatModel: 'a/b', embeddingModel: 'openai/text-embedding-3-small', chunkSize: 1000, chunkOverlap: 150, searchMode: 'hybrid', topK: 5}},
    ]);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/releases');
  });

  it('publishes with POST', async () => {
    const fetch = respond(201, row);
    await publishRelease('org-1');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/releases');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
  });

  it('trims custom names and lets the server number unnamed releases', async () => {
    const fetch = respond(201, {...row, name: 'Winter guide'});
    expect((await publishRelease('org-1', ' Winter guide ')).name).toBe('Winter guide');
    expect(fetch.mock.calls[0]![1]!.body).toBe(JSON.stringify({name: 'Winter guide'}));
    await publishRelease('org-1', '  ');
    expect(fetch.mock.calls[1]![1]!.body).toBe('{}');
  });

  it('deletes a release by organization and number', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, {status: 204}));
    await deleteRelease('org-1', 2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/releases/2');
    expect(fetch.mock.calls[0]![1]!.method).toBe('DELETE');
  });

  it('makes a release live by number', async () => {
    const fetch = respond(200, row);
    await makeReleaseLive('org-1', 2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/releases/2/live');
  });

  it('passes on the backend message when publishing is refused', async () => {
    respond(409, {detail: 'Add and index at least one source before publishing.'});
    await expect(publishRelease('org-1')).rejects.toThrow('Add and index at least one source before publishing.');
  });
});
