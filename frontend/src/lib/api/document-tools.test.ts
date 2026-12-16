import {afterEach, expect, it, vi} from 'vitest';
import {connectDocuments, disableDocuments, disconnectDocuments, getDocumentTools} from './document-tools';

afterEach(() => {
  vi.restoreAllMocks();
});

const base = '/api/v1/orgs/org/document-tools';

it('sends a key only when one was entered', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({account: 'Acme', has_documents: false}));
  expect(await connectDocuments('org', 'notion', 'secret')).toEqual({account: 'Acme', hasDocuments: false});
  await connectDocuments('org', 'notion');
  expect(request.mock.calls.map(([url, opts]) => [url, opts?.method, JSON.parse(String(opts?.body))])).toEqual([
    [base + '/notion', 'POST', {key: 'secret'}],
    [base + '/notion', 'POST', {}],
  ]);
});

it('turns off and disconnects separately', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, {status: 204}));
  await disableDocuments('org', 'google_drive');
  await disconnectDocuments('org', 'google_drive');
  expect(request.mock.calls.map(([url, opts]) => [url, opts?.method])).toEqual([
    [base + '/google_drive/disable', 'POST'],
    [base + '/google_drive', 'DELETE'],
  ]);
});

it('never keeps a key returned by mistake', async () => {
  const row = {id: 'notion', name: 'Notion', connected: true, enabled: true, account: 'Acme'};
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([{...row, key: 'unexpected'}]));
  expect(await getDocumentTools('org')).toEqual([row]);
});
