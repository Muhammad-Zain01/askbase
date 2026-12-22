import {afterEach, describe, expect, it, vi} from 'vitest';
import {connectGmail, EMAIL_SENDER, listChannels, removeChannel, testGmail, updateChannel} from './channels';

// Shaped like the FastAPI response in backend/app/schemas/channels.py.
const gmail = {id: 'g1', name: 'Gmail', instructions: '', kind: 'gmail', enabled: false, status: 'off', config: {address: 'assistant@gmail.com', allowed_users: ['ann@example.com']}, updated_at: 't', last_activity_at: null, error: null, webhook_url: null, version_pin: null, version: 3};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('gmail', () => {
  it('lists Gmail with its address and allowed senders, and no event URL', async () => {
    respond(200, [gmail]);
    const [channel] = await listChannels('org-1');
    expect(channel).toEqual({id: 'g1', name: 'Gmail', instructions: '', kind: 'gmail', enabled: false, status: 'off', updatedAt: 't', lastActivityAt: null, error: null, versionPin: null, version: 3, address: 'assistant@gmail.com', allowedUsers: ['ann@example.com'], answerAddresses: [], senderName: ''});
    expect(channel).not.toHaveProperty('webhookUrl');
  });

  it('refuses a Gmail row without its address', async () => {
    respond(200, [{...gmail, config: {allowed_users: []}}]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('connects Gmail with a write-only app password and sends the senders as config', async () => {
    const fetch = respond(201, gmail);
    await connectGmail('org-1', {name: 'Support', address: 'assistant@gmail.com', appPassword: 'abcd efgh ijkl mnop', allowedUsers: ['ann@example.com']});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/gmail');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({name: 'Support', address: 'assistant@gmail.com', app_password: 'abcd efgh ijkl mnop', allowed_users: ['ann@example.com']});
    await updateChannel('org-1', 'g1', {allowedUsers: ['@example.org']});
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/channels/g1');
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({config: {allowed_users: ['@example.org']}});
  });

  it('reads and saves the addresses it answers for on their own', async () => {
    const fetch = respond(200, {...gmail, config: {...gmail.config, answer_addresses: ['hi@example.com']}});
    expect(await updateChannel('org-1', 'g1', {answerAddresses: ['hi@example.com']})).toMatchObject({answerAddresses: ['hi@example.com']});
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({config: {answer_addresses: ['hi@example.com']}});
  });

  it('reads and saves the sender name on its own', async () => {
    const fetch = respond(200, {...gmail, config: {...gmail.config, sender_name: 'Example'}});
    expect(await updateChannel('org-1', 'g1', {senderName: 'Example'})).toMatchObject({senderName: 'Example'});
    await updateChannel('org-1', 'g1', {senderName: ''});
    expect(fetch.mock.calls.map((call) => JSON.parse(String(call[1]!.body)))).toEqual([{config: {sender_name: 'Example'}}, {config: {sender_name: ''}}]);
  });

  it('tests and removes Gmail', async () => {
    const fetch = respond(200, {address: 'assistant@gmail.com'});
    expect(await testGmail('org-1', 'g1')).toEqual({address: 'assistant@gmail.com'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/g1/test');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    fetch.mockImplementation(async () => new Response(null, {status: 204}));
    await removeChannel('org-1', 'g1');
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/channels/g1');
    expect(fetch.mock.calls[1]![1]!.method).toBe('DELETE');
  });

  it('shows why Gmail could not be connected or turned on', async () => {
    respond(502, {detail: 'Gmail rejected the address or app password. Check them and connect Gmail again.'});
    await expect(connectGmail('org-1', {name: 'Gmail', address: 'a@gmail.com', appPassword: 'x', allowedUsers: []})).rejects.toThrow('Gmail rejected');
    respond(409, {detail: 'Publish a version before turning a channel on.'});
    await expect(updateChannel('org-1', 'g1', {enabled: true})).rejects.toThrow('Publish a version');
  });

  it('recognizes addresses and whole domains', () => {
    expect(['ann@example.com', '@example.org', 'a.b+c@mail.example.co.uk'].every((id) => EMAIL_SENDER.test(id))).toBe(true);
    expect(['ann', 'ann@example', '@example', 'U01ALLOWED', 'a b@example.com'].some((id) => EMAIL_SENDER.test(id))).toBe(false);
  });
});
