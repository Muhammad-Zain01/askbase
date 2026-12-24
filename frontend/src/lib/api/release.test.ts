import {afterEach, expect, it, vi} from 'vitest';
import {getRelease} from './release';

afterEach(() => vi.unstubAllGlobals());

function answer(body: unknown) {
  const fetch = vi.fn(() => Promise.resolve(Response.json(body)));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const update = {version: '0.3.0', published_at: '2026-12-22T14:46:19Z', notes: 'Notes', url: 'https://github.com/example'};

it('reads the running version and the newer release for one organization', async () => {
  const fetch = answer({current: '0.2.1', update});
  expect(await getRelease('org 1')).toEqual({
    current: '0.2.1', update: {version: '0.3.0', publishedAt: '2026-12-22T14:46:19Z', notes: 'Notes', url: 'https://github.com/example'},
  });
  expect(fetch).toHaveBeenCalledWith('/api/v1/orgs/org%201/release', expect.anything());
  answer({current: '0.2.1', update: null});
  expect((await getRelease('org')).update).toBeNull();
});

it('refuses a release link that is not HTTPS', async () => {
  answer({current: '0.2.1', update: {...update, url: 'javascript:alert(1)'}});
  await expect(getRelease('org')).rejects.toThrow();
});
