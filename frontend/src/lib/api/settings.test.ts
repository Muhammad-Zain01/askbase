import {afterEach, describe, expect, it, vi} from 'vitest';
import {getSettings, updateSettings} from './settings';

const ORG = 'org-1';

const saved = {
  chat_model: null,
  provider: 'openrouter',
  embedding_provider: 'openrouter', embedding_slot: 'primary', previous_index: null,
  credentials: [{provider: 'openrouter', slot: 'primary', roles: ['answers', 'embeddings']}],
  chat_models: ['openai/gpt-6-luna'],
  effective_chat_model: 'openai/gpt-6-luna',
  default_chat_model: 'openai/gpt-6-luna',
  embedding_model: 'openai/text-embedding-3-small',
  embedding_models: ['openai/text-embedding-3-small', 'openai/text-embedding-3-large'],
  chunk_size: 1000,
  chunk_overlap: 150,
  updated_at: '2026-12-01T13:08:47+00:00',
};

const respond = (body: unknown, status = 200) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getSettings', () => {
  it('converts the fields', async () => {
    respond(saved);
    expect(await getSettings(ORG)).toEqual({
      chatModel: null,
      provider: 'openrouter',
      credentials: saved.credentials, previousIndex: null, embeddingProvider: 'openrouter', embeddingSlot: 'primary',
      chatModels: ['openai/gpt-6-luna'],
      effectiveChatModel: 'openai/gpt-6-luna',
      defaultChatModel: 'openai/gpt-6-luna',
      embeddingModel: 'openai/text-embedding-3-small',
      embeddingModels: ['openai/text-embedding-3-small', 'openai/text-embedding-3-large'],
      chunkSize: 1000,
      chunkOverlap: 150,
      updatedAt: '2026-12-01T13:08:47+00:00',
    });
  });
});

describe('updateSettings', () => {
  it('sends only the fields being changed, in snake_case', async () => {
    const fetch = respond(saved);
    await updateSettings(ORG, {chunkSize: 1200});
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({chunk_size: 1200});
  });

  it('sends the embedding model by its backend name', async () => {
    const fetch = respond(saved);
    await updateSettings(ORG, {embeddingModel: 'openai/text-embedding-3-large'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/settings');
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({embedding_model: 'openai/text-embedding-3-large'});
  });

  it('sends null to go back to the default model', async () => {
    const fetch = respond(saved);
    await updateSettings(ORG, {chatModel: null});
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({chat_model: null});
  });

  it('passes on the backend rule message', async () => {
    respond({detail: 'Chunk overlap must be smaller than chunk size.'}, 422);
    await expect(updateSettings(ORG, {chunkOverlap: 2000})).rejects.toThrow('Chunk overlap must be smaller than chunk size.');
  });
});
