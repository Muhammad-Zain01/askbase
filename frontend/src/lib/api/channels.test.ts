import {afterEach, describe, expect, it, vi} from 'vitest';
import {connectSlack, createApiKey, deleteApiKey, disconnectSlack, listChannels, SLACK_USER, setChannelRelease, testSlack, updateChannel} from './channels';

// Shaped like the FastAPI response in backend/app/schemas/channels.py.
const web = {kind: 'web', enabled: true, status: 'connected', config: {allowed_origins: ['https://example.com']}, keys: null, updated_at: 't', error: null, webhook_url: null, release_pin: null, release: 3};
const api = {kind: 'api', enabled: false, status: 'off', config: {}, keys: [{id: 'k1', name: 'Server', prefix: 'ab_12345678', created_at: 't'}], updated_at: 't', error: null, webhook_url: null, release_pin: 2, release: 2};
const slack = {kind: 'slack', enabled: false, status: 'setup', config: {allowed_users: []}, updated_at: null, error: null, webhook_url: null, release_pin: null, release: 3};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('channels', () => {
  it('lists the channels in one request, with the API keys on their row', async () => {
    const fetch = respond(200, [web, api]);
    expect(await listChannels('org-1')).toEqual([
      {kind: 'web', enabled: true, status: 'connected', updatedAt: 't', error: null, releasePin: null, release: 3, allowedOrigins: ['https://example.com']},
      {kind: 'api', enabled: false, status: 'off', updatedAt: 't', error: null, releasePin: 2, release: 2, keys: [{id: 'k1', name: 'Server', prefix: 'ab_12345678', createdAt: 't'}]},
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels');
  });

  it('pins a channel to a release or lets it follow the latest one', async () => {
    const fetch = respond(200, api);
    await setChannelRelease('org-1', 'api', 2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/api/release');
    expect(fetch.mock.calls[0]![1]!.method).toBe('PUT');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({release: 2});
    await setChannelRelease('org-1', 'api', null);
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({release: null});
  });

  it('refuses a response with no release fields', async () => {
    const {release_pin: _pin, ...incomplete} = web;
    respond(200, [incomplete]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('refuses a response that is not a known channel', async () => {
    respond(200, [{...web, kind: 'fax'}]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('sends only what changed', async () => {
    const fetch = respond(200, web);
    await updateChannel('org-1', 'web', {allowedOrigins: ['https://example.com']});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/web');
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({config: {allowed_origins: ['https://example.com']}});
    await updateChannel('org-1', 'web', {enabled: false});
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({enabled: false});
  });

  it('shows why a channel could not be turned on', async () => {
    respond(409, {detail: 'Publish a release before turning a channel on.'});
    await expect(updateChannel('org-1', 'api', {enabled: true})).rejects.toThrow('Publish a release');
  });

  it('returns a key once, when it is created, and deletes it by id', async () => {
    const fetch = respond(201, {id: 'k1', name: 'Server', prefix: 'ab_12345678', created_at: 't', key: 'ab_12345678secret'});
    expect((await createApiKey('org-1', 'Server')).key).toBe('ab_12345678secret');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/api/keys');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({name: 'Server'});
    fetch.mockImplementation(async () => new Response(null, {status: 204}));
    await deleteApiKey('org-1', 'k/1');
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/channels/api/keys/k%2F1');
  });

  it('lists Slack before it is connected, with its event URL once it is', async () => {
    respond(200, [slack, {...slack, status: 'off', config: {allowed_users: ['U01ALLOWED']}, updated_at: 't', webhook_url: 'https://askbase.example.com/api/v1/channels/c1/webhook'}]);
    const [unconnected, connected] = await listChannels('org-1');
    expect(unconnected).toMatchObject({kind: 'slack', status: 'setup', allowedUsers: [], webhookUrl: null, updatedAt: null});
    expect(connected).toMatchObject({allowedUsers: ['U01ALLOWED'], webhookUrl: 'https://askbase.example.com/api/v1/channels/c1/webhook'});
  });

  it('refuses a Slack row without its event URL field', async () => {
    const {webhook_url: _url, ...incomplete} = slack;
    respond(200, [incomplete]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('connects Slack with write-only secrets and sends the allowed users as config', async () => {
    const fetch = respond(201, slack);
    await connectSlack('org-1', {botToken: 'xoxb-1', signingSecret: 'secret', allowedUsers: ['U01ALLOWED']});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/slack');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({bot_token: 'xoxb-1', signing_secret: 'secret', allowed_users: ['U01ALLOWED']});
    await updateChannel('org-1', 'slack', {allowedUsers: ['U02ALLOWED']});
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({config: {allowed_users: ['U02ALLOWED']}});
  });

  it('tests and disconnects Slack', async () => {
    const fetch = respond(200, {team: 'Acme', bot: 'askbase'});
    expect(await testSlack('org-1')).toEqual({team: 'Acme', bot: 'askbase'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/slack/test');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    fetch.mockImplementation(async () => new Response(null, {status: 204}));
    await disconnectSlack('org-1');
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/channels/slack');
    expect(fetch.mock.calls[1]![1]!.method).toBe('DELETE');
  });

  it('shows why Slack could not be turned on', async () => {
    respond(422, {detail: 'Slack needs at least one allowed Slack user to be on.'});
    await expect(updateChannel('org-1', 'slack', {enabled: true})).rejects.toThrow('allowed Slack user');
  });

  it('recognizes Slack member ids', () => {
    expect(['U01ALLOWED', 'W012A3CDE4F'].every((id) => SLACK_USER.test(id))).toBe(true);
    expect(['u1', 'U1', 'C01ALLOWED', 'someone@example.com'].some((id) => SLACK_USER.test(id))).toBe(false);
  });
});
