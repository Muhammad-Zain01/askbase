import {afterEach, describe, expect, it, vi} from 'vitest';
import {getSettings, updateSettings} from './settings';

const saved = {
  chat_model: null,
  effective_chat_model: 'openai/gpt-6-luna',
  default_chat_model: 'openai/gpt-6-luna',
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
    expect(await getSettings()).toEqual({
      chatModel: null,
      effectiveChatModel: 'openai/gpt-6-luna',
      defaultChatModel: 'openai/gpt-6-luna',
      chunkSize: 1000,
      chunkOverlap: 150,
      updatedAt: '2026-12-01T13:08:47+00:00',
    });
  });
});

describe('updateSettings', () => {
  it('sends only the fields being changed, in snake_case', async () => {
    const fetch = respond(saved);
    await updateSettings({chunkSize: 1200});
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({chunk_size: 1200});
  });

  it('sends null to go back to the default model', async () => {
    const fetch = respond(saved);
    await updateSettings({chatModel: null});
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({chat_model: null});
  });

  it('passes on the backend rule message', async () => {
    respond({detail: 'Chunk overlap must be smaller than chunk size.'}, 422);
    await expect(updateSettings({chunkOverlap: 2000})).rejects.toThrow('Chunk overlap must be smaller than chunk size.');
  });
});
