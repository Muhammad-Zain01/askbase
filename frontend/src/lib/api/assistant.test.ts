import {afterEach, describe, expect, it, vi} from 'vitest';
import {getAssistant, updateAssistant} from './assistant';

const assistant = {
  instructions: 'Be brief.', chat_model: null, effective_chat_model: 'a/b', top_k: 5, show_sources: true,
  history_retention_days: 90, updated_at: 't',
};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('assistant', () => {
  it('reads the assistant in camelCase', async () => {
    const fetch = respond(200, assistant);
    expect(await getAssistant('org-1')).toEqual({
      instructions: 'Be brief.', chatModel: null, effectiveChatModel: 'a/b', topK: 5, showSources: true,
      historyRetentionDays: 90, updatedAt: 't',
    });
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/assistant');
  });

  it('sends only what changed, and null to go back to the organization model', async () => {
    const fetch = respond(200, assistant);
    await updateAssistant('org-1', {chatModel: null, showSources: false});
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({chat_model: null, show_sources: false});
  });
});
