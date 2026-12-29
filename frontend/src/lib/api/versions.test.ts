import {afterEach, describe, expect, it, vi} from 'vitest';
import {deleteVersion, listVersions, publishVersion, saveVersionAs, updateVersion, updateVersionTools} from './versions';

const row = {
  number: 2,
  name: 'Winter guide',
  note: null,
  snapshot: 1,
  created_at: 'c',
  point_count: 7,
  in_use: true,
  settings: {chat_model: 'a/b', embedding_model: 'openai/text-embedding-3-small', chunk_size: 1000, chunk_overlap: 150, top_k: 5, instructions: ''},
  tools: {knowledge: true, web: ['search_news'], web_call_limit: 2, operations: [{connector_id: 'c1', connector_name: 'Orders', kind: 'api', name: 'lookup', method: null}]},
};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), {status}));
const sent = (fetch: ReturnType<typeof respond>, call = 0) => JSON.parse(String(fetch.mock.calls[call]![1]!.body));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('versions', () => {
  it('lists them in camelCase with the settings each answers with and the snapshot it reads', async () => {
    const fetch = respond(200, [row]);
    expect(await listVersions('org-1')).toEqual([
      {number: 2, name: 'Winter guide', note: null, snapshot: 1, createdAt: 'c', passageCount: 7, inUse: true,
        settings: {chatModel: 'a/b', embeddingModel: 'openai/text-embedding-3-small', chunkSize: 1000, chunkOverlap: 150, topK: 5, instructions: ''},
        tools: {knowledge: true, web: ['search_news'], webCallLimit: 2, operations: [{connectorId: 'c1', connectorName: 'Orders', kind: 'api', name: 'lookup', method: null}]}},
    ]);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/versions');
  });

  it('publishes the draft with a trimmed name and an optional note', async () => {
    const fetch = respond(201, row);
    await publishVersion('org-1', {name: ' Winter guide ', note: '  '});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/versions');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    expect(sent(fetch)).toEqual({name: 'Winter guide'});
    await publishVersion('org-1', {name: 'Next', note: ' Before pricing '});
    expect(sent(fetch, 1)).toEqual({name: 'Next', note: 'Before pricing'});
  });

  it('freezes the chosen tools when publishing or saving, and sends none when none are given', async () => {
    const fetch = respond(201, row);
    const tools = {knowledge: false, web: ['search_web' as const], operations: [{connectorId: 'c1', name: 'lookup'}]};
    await publishVersion('org-1', {name: 'Web'}, tools);
    expect(sent(fetch)).toEqual({name: 'Web', tools: {knowledge: false, web: ['search_web'], operations: [{connector_id: 'c1', name: 'lookup'}]}});
    await saveVersionAs('org-1', 1, {name: 'Copy'}, {}, tools);
    expect(sent(fetch, 1).tools).toEqual({knowledge: false, web: ['search_web'], operations: [{connector_id: 'c1', name: 'lookup'}]});
    await publishVersion('org-1', {name: 'Plain'});
    expect(sent(fetch, 2)).toEqual({name: 'Plain'});
  });

  it('saves a version again with only the settings that changed', async () => {
    const fetch = respond(201, row);
    await saveVersionAs('org-1', 1, {name: 'Shorter'}, {topK: 2});
    expect(sent(fetch)).toEqual({name: 'Shorter', from_version: 1, settings: {top_k: 2}});
    await saveVersionAs('org-1', 1, {name: 'Copy'});
    expect(sent(fetch, 1)).toEqual({name: 'Copy', from_version: 1});
  });

  it('changes only the name and note, and clears a note with null', async () => {
    const fetch = respond(200, row);
    await updateVersion('org-1', 2, {name: ' Renamed '});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/versions/2');
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(sent(fetch)).toEqual({name: 'Renamed'});
    await updateVersion('org-1', 2, {note: ' '});
    expect(sent(fetch, 1)).toEqual({note: null});
    await updateVersion('org-1', 2, {note: 'Why'});
    expect(sent(fetch, 2)).toEqual({note: 'Why'});
  });

  it('changes the tools of the same version and says which tools it started from', async () => {
    const fetch = respond(200, [row]);
    const [version] = await listVersions('org-1');
    fetch.mockImplementation(async () => new Response(JSON.stringify(row)));
    await updateVersionTools('org-1', version!, {knowledge: true, web: [], operations: []});
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/versions/2/tools');
    expect(fetch.mock.calls[1]![1]!.method).toBe('PUT');
    expect(sent(fetch, 1)).toEqual({
      tools: {knowledge: true, web: [], operations: []},
      replaces: {knowledge: true, web: ['search_news'], web_call_limit: 2, operations: [{connector_id: 'c1', name: 'lookup'}]},
    });
  });

  it('deletes a version by organization and number', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, {status: 204}));
    await deleteVersion('org-1', 2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/versions/2');
    expect(fetch.mock.calls[0]![1]!.method).toBe('DELETE');
  });

  it('passes on the backend message when publishing or saving is refused', async () => {
    respond(409, {detail: 'Add and index at least one source before publishing.'});
    await expect(publishVersion('org-1', {name: 'x'})).rejects.toThrow('Add and index at least one source before publishing.');
    respond(409, {detail: 'The provider, embedding model and chunking belong to the saved knowledge. Publish the Draft to change them.'});
    await expect(saveVersionAs('org-1', 1, {name: 'x'})).rejects.toThrow('Publish the Draft');
  });
});
