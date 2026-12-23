import {afterEach, expect, it, vi} from 'vitest';
import {disconnectLangfuse, getLangfuse, saveLangfuse, testLangfuse} from './observability';

const row = {
  base_url: 'https://cloud.langfuse.com', public_key: 'pk', has_secret: true, enabled: true, include_content: false,
  project_name: 'Support', last_sent_at: null, last_error: null, last_error_at: null, updated_at: '2026-12-23T10:00:00+00:00',
};
const keys = {baseUrl: 'https://cloud.langfuse.com', publicKey: 'pk', secretKey: ''};
const answer = (body: unknown, status = 200) => {
  const send = vi.fn((_path: string, _init: RequestInit) => Promise.resolve(new Response(status === 204 ? null : JSON.stringify(body), {status})));
  vi.stubGlobal('fetch', send);
  return send;
};
const body = (send: ReturnType<typeof answer>) => JSON.parse(send.mock.calls[0]![1].body as string) as unknown;

afterEach(() => vi.unstubAllGlobals());

it('reads one organization’s connection, or none', async () => {
  const send = answer(row);
  await expect(getLangfuse('org/1')).resolves.toMatchObject({projectName: 'Support', includeContent: false, lastError: null});
  expect(send.mock.calls[0]![0]).toBe('/api/v1/orgs/org%2F1/observability');
  answer(null);
  await expect(getLangfuse('org')).resolves.toBeNull();
});

it('leaves the secret out of the request unless one was entered', async () => {
  let send = answer(row);
  await saveLangfuse('org', {...keys, enabled: false, includeContent: true});
  expect(body(send)).toEqual({base_url: 'https://cloud.langfuse.com', public_key: 'pk', enabled: false, include_content: true});
  send = answer({project_name: 'Support'});
  await expect(testLangfuse('org', {...keys, secretKey: 'sk'})).resolves.toBe('Support');
  expect(send.mock.calls[0]![0]).toBe('/api/v1/orgs/org/observability/test');
  expect(body(send)).toEqual({base_url: 'https://cloud.langfuse.com', public_key: 'pk', secret_key: 'sk'});
});

it('disconnects and passes on what the server says went wrong', async () => {
  const send = answer(null, 204);
  await disconnectLangfuse('org');
  expect(send.mock.calls[0]![1].method).toBe('DELETE');
  answer({detail: 'Langfuse did not accept these keys.'}, 422);
  await expect(testLangfuse('org', keys)).rejects.toThrow('Langfuse did not accept these keys.');
});
