/** How often an open setup step asks whether the provider has done its part, and when it gives up. */
const EVERY_MS = 3_000;
const LIMIT_MS = 10 * 60_000;

/**
 * Reads again and again until `done`, one request at a time and only while the page is visible. Returns what stops it.
 * A read that fails is simply tried again on the next round.
 */
export function watch<T>({read, done, visible}: {read: (signal: AbortSignal) => Promise<T>; done: (value: T) => boolean; visible: () => boolean}): () => void {
  const until = Date.now() + LIMIT_MS;
  const controller = new AbortController();
  let timer = setTimeout(round, EVERY_MS);

  async function round() {
    if (Date.now() >= until) return;
    if (visible()) {
      try {
        if (done(await read(controller.signal))) return;
      } catch {
        // The next round tries again.
      }
    }
    if (!controller.signal.aborted) timer = setTimeout(round, EVERY_MS);
  }

  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
