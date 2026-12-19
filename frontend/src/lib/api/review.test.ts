import {afterEach, expect, it, vi} from 'vitest';
import {bindReview, reviewFor} from './review';

afterEach(() => vi.unstubAllGlobals());

it('keeps review proof in this frame and out of chat serialization', async () => {
  const answer = {answer: 'Review first'};
  const nonce = 'a'.repeat(64);
  expect(() => bindReview(answer, '/chat', '../outside', nonce)).toThrow();
  const id = 'b'.repeat(32);
  bindReview(answer, '/chat', id, nonce);
  expect(reviewFor({...answer})).toBeUndefined();
  expect(JSON.stringify(answer)).not.toContain(nonce);
  const send = vi.fn().mockResolvedValue(Response.json({status: 'declined'}));
  vi.stubGlobal('fetch', send);
  expect(await reviewFor(answer)!('cancel')).toEqual({status: 'declined'});
  expect(send).toHaveBeenCalledWith('/chat/actions/' + id, expect.objectContaining({
    method: 'POST', cache: 'no-store', body: '{"action":"cancel"}',
    headers: expect.objectContaining({'X-AskBase-Review': nonce}),
  }));
});

it('rejects an unrecognized result or credential on a receipt', async () => {
  const answer = {};
  bindReview(answer, '/chat', 'a'.repeat(32), 'b'.repeat(64));
  for (const body of [{status: 'ok'}, {status: 'completed', rows: [{}], approval: 'private'},
    {status: 'completed', rows: [{}, {}]}]) {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(body)));
    await expect(reviewFor(answer)!('status')).rejects.toThrow();
  }
});
