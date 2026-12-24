import {afterEach, describe, expect, it, vi} from 'vitest';
import {connectTelegram, listChannels, replaceChannelCredentials, TELEGRAM_USER, testTelegram, updateChannel} from './channels';

const telegram = {id: 't1', name: 'Bot', instructions: '', kind: 'telegram', enabled: false, status: 'off', config: {bot_id: '12345', username: 'askbase_bot', allowed_users: ['@ann_lee']}, updated_at: 't', last_activity_at: null, error: null, version_pin: null, version: 1, keys: null, webhook_url: null};

function respond(status: number, body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}}));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const sent = (fetch: ReturnType<typeof respond>) => [String(fetch.mock.calls[0]![0]), fetch.mock.calls[0]![1]!.method, JSON.parse(String(fetch.mock.calls[0]![1]!.body ?? '{}'))];

afterEach(() => vi.unstubAllGlobals());

describe('telegram', () => {
  it('lists a bot with its username and allowed people', async () => {
    respond(200, [telegram]);
    expect((await listChannels('org-1'))[0]).toEqual({id: 't1', name: 'Bot', instructions: '', kind: 'telegram', enabled: false, status: 'off', updatedAt: 't', lastActivityAt: null, error: null, versionPin: null, version: 1, username: 'askbase_bot', allowedUsers: ['@ann_lee']});
    respond(200, [{...telegram, config: {allowed_users: []}}]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('connects with a write-only token', async () => {
    const fetch = respond(201, telegram);
    const channel = await connectTelegram('org-1', {name: 'Bot', botToken: '12345:secret', allowedUsers: ['@ann_lee']});
    expect(sent(fetch)).toEqual(['/api/v1/orgs/org-1/channels/telegram', 'POST', {name: 'Bot', bot_token: '12345:secret', allowed_users: ['@ann_lee']}]);
    expect(JSON.stringify(channel)).not.toContain('secret');
  });

  it('saves allowed people, replaces the token and tests the bot', async () => {
    let fetch = respond(200, telegram);
    await updateChannel('org-1', 't1', {allowedUsers: []});
    expect(sent(fetch)).toEqual(['/api/v1/orgs/org-1/channels/t1', 'PATCH', {config: {allowed_users: []}}]);
    fetch = respond(200, telegram);
    await replaceChannelCredentials('org-1', 't1', {bot_token: 'new'});
    expect(sent(fetch)).toEqual(['/api/v1/orgs/org-1/channels/t1/credentials', 'PUT', {bot_token: 'new'}]);
    respond(200, {username: 'askbase_bot', name: 'AskBase'});
    expect(await testTelegram('org-1', 't1')).toEqual({username: 'askbase_bot', name: 'AskBase'});
  });

  it('shows why a bot could not be connected', async () => {
    respond(409, {detail: 'This Telegram bot is already connected to another channel.'});
    await expect(connectTelegram('org-1', {name: 'Bot', botToken: 'x', allowedUsers: []})).rejects.toThrow('already connected');
  });

  it('accepts lowercase usernames and numeric ids', () => {
    expect(['@ann_lee', '@abcd', '5001', '@Ann', 'ann_lee', '0', '-5', '@abc'].map((user) => TELEGRAM_USER.test(user))).toEqual([true, true, true, false, false, false, false, false]);
  });
});
