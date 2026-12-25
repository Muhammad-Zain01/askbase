import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {watch} from './watch';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('reads until it is done, and tries again after a failure', async () => {
  const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(1).mockResolvedValue(2);
  watch({read, done: (value) => value === 2, visible: () => true});
  await vi.advanceTimersByTimeAsync(30_000);
  expect(read).toHaveBeenCalledTimes(3);
});

it('never sends a second request while one is waiting', async () => {
  const read = vi.fn(() => new Promise<number>(() => undefined));
  watch({read, done: () => true, visible: () => true});
  await vi.advanceTimersByTimeAsync(30_000);
  expect(read).toHaveBeenCalledTimes(1);
});

it('waits while the page is hidden, and stops after ten minutes', async () => {
  let shown = false;
  const read = vi.fn().mockResolvedValue(1);
  watch({read, done: () => false, visible: () => shown});
  await vi.advanceTimersByTimeAsync(30_000);
  expect(read).not.toHaveBeenCalled();
  shown = true;
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  const sent = read.mock.calls.length;
  expect(sent).toBeGreaterThan(100);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(read).toHaveBeenCalledTimes(sent);
});

it('cancels the open request when it is stopped', async () => {
  let signal: AbortSignal | undefined;
  const read = vi.fn((given: AbortSignal) => { signal = given; return new Promise<number>(() => undefined); });
  const stop = watch({read, done: () => true, visible: () => true});
  await vi.advanceTimersByTimeAsync(3_000);
  stop();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(signal?.aborted).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
});
