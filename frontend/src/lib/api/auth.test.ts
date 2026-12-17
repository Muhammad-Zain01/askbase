import {afterEach, describe, expect, it, vi} from 'vitest';
import {changePassword, getAuthStatus, logIn, register} from './auth';
import {addTeamMember, listMembers} from './members';

const respond = (status: number, body?: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), {status}));
const sent = (fetch: ReturnType<typeof respond>) => JSON.parse(fetch.mock.calls[0]![1]!.body as string) as unknown;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('auth', () => {
  it('reads who is signed in, and whether a new installation needs its first account', async () => {
    respond(200, {setup_required: true, user: null});
    expect(await getAuthStatus()).toEqual({setupRequired: true, user: null});
  });

  it('signs in with an email and password', async () => {
    const fetch = respond(200, {id: 'u1', email: 'a@b.co', name: 'Ann'});
    expect(await logIn({email: 'a@b.co', password: 'secret secret'})).toEqual({id: 'u1', email: 'a@b.co', name: 'Ann'});
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/auth/login');
    expect(sent(fetch)).toEqual({email: 'a@b.co', password: 'secret secret'});
  });

  it('sends the password change in the names the backend expects', async () => {
    const fetch = respond(204);
    await changePassword({currentPassword: 'old', password: 'new password'});
    expect(sent(fetch)).toEqual({current_password: 'old', password: 'new password'});
  });

  it('submits the owner account and organization setup together', async () => {
    const fetch = respond(201, {id: 'u1', email: 'a@b.co', name: 'Ann'});
    const body = {name: 'Ann', email: 'a@b.co', password: 'long enough pw', organization: {
      name: 'Acme', settings: {provider: 'openai' as const, embedding_provider: 'openai' as const, embedding_slot: 'primary' as const, api_key: 'test-key', chat_model: 'openai/gpt-5-mini',
        embedding_model: 'openai/text-embedding-3-small', chunk_size: 750, chunk_overlap: 100},
    }};
    await register(body);
    expect(sent(fetch)).toEqual(body);
  });
});

describe('members', () => {
  it('lists the people of one organization', async () => {
    const fetch = respond(200, [{user_id: 'u1', email: 'a@b.co', name: 'Ann', role: 'owner', joined_at: 'j', is_founder: true}]);
    expect(await listMembers('o 1')).toEqual([{userId: 'u1', email: 'a@b.co', name: 'Ann', role: 'owner', joinedAt: 'j', isFounder: true}]);
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/o%201/members');
  });

  it('adds a team member directly with a password for the new account', async () => {
    const fetch = respond(201, {user_id: 'u2', email: 'a@b.co', name: 'a', role: 'member', joined_at: 'j', is_founder: false});
    expect((await addTeamMember('o1', 'a@b.co', 'long enough pw')).role).toBe('member');
    expect(fetch.mock.calls[0]![0]).toBe('/api/v1/orgs/o1/members');
    expect(sent(fetch)).toEqual({email: 'a@b.co', password: 'long enough pw'});
  });
});
