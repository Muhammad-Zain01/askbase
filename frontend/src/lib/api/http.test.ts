import {afterEach, describe, expect, it, vi} from 'vitest';
import {describeFailure, requestNoContent, sessionEvents} from './http';
import {listDocuments} from './documents';

const respond = (status: number, body: unknown) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('describeFailure', () => {
  it('uses the detail string from a handled backend error', () => {
    expect(describeFailure(413, {detail: 'Upload a file of 2 MiB or less.'})).toBe('Upload a file of 2 MiB or less.');
  });

  it('uses the first message from a validation error', () => {
    expect(describeFailure(422, {detail: [{msg: 'Value error, Enter a question.'}]})).toBe('Enter a question.');
  });

  it('explains an unreachable backend when the proxy answers with no body', () => {
    expect(describeFailure(502, null)).toMatch(/Cannot reach the API/);
  });

  it('falls back to the status code', () => {
    expect(describeFailure(418, {unexpected: true})).toBe('The request failed (HTTP 418). Try again.');
  });
});


describe('request', () => {
  it('rechecks the session on private 401s without redirecting rejected logins or public chat', async () => {
    const expired = vi.fn();
    sessionEvents.addEventListener('unauthorized', expired);
    try {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, {status: 401}));
      for (const path of ['/api/v1/auth/login', '/api/v1/public/assistants/example/chat']) {
        await expect(requestNoContent(path, {})).rejects.toMatchObject({status: 401});
      }
      expect(expired).not.toHaveBeenCalled();
      await expect(listDocuments('org-1')).rejects.toMatchObject({status: 401});
      expect(expired).toHaveBeenCalledOnce();
    } finally {
      sessionEvents.removeEventListener('unauthorized', expired);
    }
  });

  it('reports a network failure as an unreachable backend', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(listDocuments('org-1')).rejects.toThrow(/Cannot reach the API/);
  });

  it('passes a cancellation through unchanged', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new DOMException('Aborted', 'AbortError'));
    await expect(listDocuments('org-1')).rejects.toMatchObject({name: 'AbortError'});
  });

  it('rejects a response with the wrong shape', async () => {
    respond(200, {not: 'a list'});
    await expect(listDocuments('org-1')).rejects.toThrow(/does not understand/);
  });
});
