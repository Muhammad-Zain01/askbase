import {afterEach, describe, expect, it, vi} from 'vitest';
import {addChannel, connectSlack, listChannels, removeChannel, SLACK_USER, setChannelVersion, testSlack, updateChannel} from './channels';

// Shaped like the FastAPI response in backend/app/schemas/channels.py.
const web = {id: 'w1', name: 'Web chat', instructions: '', kind: 'web', enabled: true, status: 'connected', config: {title: 'Docs'}, keys: null, updated_at: 't', last_activity_at: null, error: null, webhook_url: null, version_pin: null, version: 3};
const api = {id: 'a1', name: 'API', instructions: 'Be brief.', kind: 'api', enabled: false, status: 'off', config: {}, keys: [{id: 'k1', name: 'Server', prefix: 'ab_12345678', created_at: 't', created_by: null, last_used_at: null}], updated_at: 't', last_activity_at: null, error: null, webhook_url: null, version_pin: 2, version: 2};
const slack = {id: 's1', name: 'Slack', instructions: '', kind: 'slack', enabled: false, status: 'off', config: {allowed_users: []}, updated_at: 't', last_activity_at: null, error: null, webhook_url: null, version_pin: null, version: 3};
const respond = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body), {status}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('channels', () => {
  it('lists the channels in one request, with the API keys on their row', async () => {
    const fetch = respond(200, [web, api]);
    expect(await listChannels('org-1')).toEqual([
      {id: 'w1', name: 'Web chat', instructions: '', kind: 'web', enabled: true, status: 'connected', updatedAt: 't', lastActivityAt: null, error: null, versionPin: null, version: 3, title: 'Docs'},
      {id: 'a1', name: 'API', instructions: 'Be brief.', kind: 'api', enabled: false, status: 'off', updatedAt: 't', lastActivityAt: null, error: null, versionPin: 2, version: 2, keys: [{id: 'k1', name: 'Server', prefix: 'ab_12345678', createdAt: 't', createdBy: null, lastUsedAt: null}]},
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels');
  });

  it('pins a channel to a version or lets it follow the latest one', async () => {
    const fetch = respond(200, api);
    await setChannelVersion('org-1', 'a1', 2);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/a1/version');
    expect(fetch.mock.calls[0]![1]!.method).toBe('PUT');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({version: 2});
    await setChannelVersion('org-1', 'a1', null);
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({version: null});
  });

  it('refuses a response with no version fields', async () => {
    const {version_pin: _pin, ...incomplete} = web;
    respond(200, [incomplete]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('refuses a response that is not a known channel', async () => {
    respond(200, [{...web, kind: 'fax'}]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('sends only what changed', async () => {
    const widget = {...web, kind: 'widget', accepts_legacy_embed: false, config: {welcome: 'Hi', autofocus: false, allowed_origins: []}};
    const fetch = respond(200, widget);
    await updateChannel('org-1', 'w1', {allowedOrigins: ['https://example.com']});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/w1');
    expect(fetch.mock.calls[0]![1]!.method).toBe('PATCH');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({config: {allowed_origins: ['https://example.com']}});
    await updateChannel('org-1', 'w1', {enabled: false});
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({enabled: false});
    await updateChannel('org-1', 'w1', {name: 'Docs', instructions: 'Answer briefly.'});
    expect(JSON.parse(String(fetch.mock.calls[2]![1]!.body))).toEqual({name: 'Docs', instructions: 'Answer briefly.'});
  });

  it('reads a Vapi channel and saves one of its settings, including no daily limit', async () => {
    const config = {greeting: 'Hi', paused_message: 'Closed.', waiting_message: '', trouble_message: 'Sorry.', daily_limit: null};
    const fetch = respond(200, {...api, kind: 'vapi', config, endpoint_url: 'https://ask.example.com/api/v1/vapi'});
    expect(await updateChannel('org-1', 'a1', {dailyLimit: null})).toMatchObject({
      kind: 'vapi', endpointUrl: 'https://ask.example.com/api/v1/vapi', greeting: 'Hi', pausedMessage: 'Closed.', waitingMessage: '', troubleMessage: 'Sorry.', dailyLimit: null,
    });
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({config: {daily_limit: null}});
    await updateChannel('org-1', 'a1', {waitingMessage: ''});
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({config: {waiting_message: ''}});
  });

  it('shows why a channel could not be turned on', async () => {
    respond(409, {detail: 'Publish a version before turning a channel on.'});
    await expect(updateChannel('org-1', 'a1', {enabled: true})).rejects.toThrow('Publish a version');
  });

  it('lists Slack with its event URL once the installation has a public address', async () => {
    respond(200, [slack, {...slack, config: {allowed_users: ['U01ALLOWED']}, webhook_url: 'https://askbase.example.com/api/v1/channels/c1/webhook'}]);
    const [withoutAddress, connected] = await listChannels('org-1');
    expect(withoutAddress).toMatchObject({kind: 'slack', status: 'off', allowedUsers: [], webhookUrl: null});
    expect(connected).toMatchObject({allowedUsers: ['U01ALLOWED'], webhookUrl: 'https://askbase.example.com/api/v1/channels/c1/webhook'});
  });

  it('refuses a Slack row without its event URL field', async () => {
    const {webhook_url: _url, ...incomplete} = slack;
    respond(200, [incomplete]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('connects Slack with write-only secrets and sends the allowed users as config', async () => {
    const fetch = respond(201, slack);
    await connectSlack('org-1', {name: 'Support', botToken: 'xoxb-1', signingSecret: 'secret', allowedUsers: ['U01ALLOWED']});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/slack');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({name: 'Support', bot_token: 'xoxb-1', signing_secret: 'secret', allowed_users: ['U01ALLOWED']});
    await updateChannel('org-1', 's1', {allowedUsers: ['U02ALLOWED']});
    expect(JSON.parse(String(fetch.mock.calls[1]![1]!.body))).toEqual({config: {allowed_users: ['U02ALLOWED']}});
  });

  it('adds a channel with a name and removes one by id', async () => {
    const fetch = respond(201, web);
    expect(await addChannel('org-1', 'web', 'Docs')).toMatchObject({kind: 'web'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    expect(JSON.parse(String(fetch.mock.calls[0]![1]!.body))).toEqual({kind: 'web', name: 'Docs'});
    fetch.mockImplementation(async () => new Response(null, {status: 204}));
    await removeChannel('org-1', 'a1');
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/channels/a1');
    expect(fetch.mock.calls[1]![1]!.method).toBe('DELETE');
  });

  it('lists several channels of one kind, each with its own id', async () => {
    respond(200, [web, {...web, id: 'w2', name: 'Docs'}]);
    expect((await listChannels('org-1')).map((channel) => [channel.id, channel.name])).toEqual([['w1', 'Web chat'], ['w2', 'Docs']]);
  });

  it('refuses a channel with no id or name', async () => {
    const {id: _id, ...noId} = web;
    respond(200, [noId]);
    await expect(listChannels('org-1')).rejects.toThrow();
    const {name: _name, ...noName} = web;
    respond(200, [noName]);
    await expect(listChannels('org-1')).rejects.toThrow();
  });

  it('tests and removes Slack by id', async () => {
    const fetch = respond(200, {team: 'Acme', bot: 'askbase'});
    expect(await testSlack('org-1', 's1')).toEqual({team: 'Acme', bot: 'askbase'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/org-1/channels/s1/test');
    expect(fetch.mock.calls[0]![1]!.method).toBe('POST');
    fetch.mockImplementation(async () => new Response(null, {status: 204}));
    await removeChannel('org-1', 's1');
    expect(fetch.mock.calls[1]![0]).toBe('/api/v1/orgs/org-1/channels/s1');
    expect(fetch.mock.calls[1]![1]!.method).toBe('DELETE');
  });

  it('shows why Slack could not be turned on', async () => {
    respond(422, {detail: 'Slack needs at least one allowed Slack user to be on.'});
    await expect(updateChannel('org-1', 's1', {enabled: true})).rejects.toThrow('allowed Slack user');
  });

  it('recognizes Slack member ids', () => {
    expect(['U01ALLOWED', 'W012A3CDE4F'].every((id) => SLACK_USER.test(id))).toBe(true);
    expect(['u1', 'U1', 'C01ALLOWED', 'someone@example.com'].some((id) => SLACK_USER.test(id))).toBe(false);
  });
});
