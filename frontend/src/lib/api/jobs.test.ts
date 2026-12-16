import {afterEach, expect, it, vi} from 'vitest';
import {listJobs, retryBackgroundJob} from './jobs';

afterEach(() => { vi.restoreAllMocks(); });

it.each([0, 1, 100])('reads a page of %i terminal jobs with a single request', async (length) => {
  const jobs = Array.from({length}, (_, index) => ({
    id: String(index), title: 'fixture', kind: 'ingest_file', target_id: 'doc', target_available: false,
    status: 'failed', stage: null, completed: 0, total: 3, attempts: 1, error: 'Try again.',
    created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:01:00Z',
  }));
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(jobs));
  expect(await listJobs('a')).toEqual(jobs);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[0]).toBe('/api/v1/orgs/a/jobs?history_limit=100');
});

it('does not repeat a retry when its response is incomplete', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({status: 'queued'}));
  await expect(retryBackgroundJob('a', 'job')).rejects.toThrow(/Check the result/);
  expect(fetch).toHaveBeenCalledOnce();
});
