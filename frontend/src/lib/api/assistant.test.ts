import {afterEach, describe, expect, it, vi} from 'vitest';
import {createApiKey, getAssistant, listApiKeys, updateAssistant} from './assistant';

const assistant = {
  instructions: 'Be brief.', chat_model: null, effective_chat_model: 'a/b', top_k: 5, published: true, show_sources: true,
  allowed_origins: ['https://example.com'], history_retention_days: 90, live_release: 2, updated_at: 't',
};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('assistant', () => {
  it('reads the assistant in camelCase', async () => {
    const fetch = respond(200, assistant);
    expect(await getAssistant('org-1')).toEqual({
      instructions: 'Be brief.', chatModel: null, effectiveChatModel: 'a/b', topK: 5, published: true, showSources: true,
      allowedOrigins: ['https://example.com'], historyRetentionDays: 90, liveRelease: 2, updatedAt: 't',
    });
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/assistant');
  });

  it('sends only what changed, and null to go back to the organization model', async () => {
    const fetch = respond(200, assistant);
    await updateAssistant('org-1', {published: false, chatModel: null, showSources: false});
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({published: false, chat_model: null, show_sources: false});
  });

  it('shows why the assistant could not be turned on', async () => {
    respond(409, {detail: 'Publish a release before turning the assistant on.'});
    await expect(updateAssistant('org-1', {published: true})).rejects.toThrow('Publish a release');
  });
});

describe('API keys', () => {
  it('lists keys without any secret', async () => {
    respond(200, [{id: 'k1', name: 'Server', prefix: 'ab_12345678', created_at: 't'}]);
    expect(await listApiKeys('org-1')).toEqual([{id: 'k1', name: 'Server', prefix: 'ab_12345678', createdAt: 't'}]);
  });

  it('returns the key once, when it is created', async () => {
    const fetch = respond(201, {id: 'k1', name: 'Server', prefix: 'ab_12345678', created_at: 't', key: 'ab_12345678secret'});
    expect((await createApiKey('org-1', 'Server')).key).toBe('ab_12345678secret');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({name: 'Server'});
  });
});
