import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {CreatedKeys} from '@/features/team/remove-member';
import {KEY_PERMISSIONS, type KeyEntry} from '@/lib/api';
import {TooltipProvider} from '@/ui/tooltip';
import {PermissionList} from './agent-key';
import {agentAddress, AGENTS} from './agent-setup';
import {ConnectAgent} from './connect-agent';
import {ChangeList} from './key-changes';
import {KeyFacts} from './key-details';
import {accessLabel, PERMISSION_ORDER, READ_ONLY, STARTING_POINTS, startingPoint} from './permissions';
import {KeysPanel} from './keys-panel';
import {KeysTable} from './keys-table';

const key = (overrides: Partial<KeyEntry> = {}): KeyEntry => ({
  id: 'k1', name: 'Website', prefix: 'ab_12345678', createdAt: '2026-12-12T10:00:00Z', createdBy: {email: 'olive@example.com', member: true},
  lastUsedAt: null, access: {kind: 'channel', channelId: 'a b', channelName: 'Partner API', channelKind: 'api'}, revokedAt: null, revokedBy: null, ...overrides,
});
const agent = (status: 'active' | 'expired' | 'stopped', overrides: Partial<KeyEntry> = {}) => key({
  id: 'w1', name: 'Claude', prefix: 'abw_123456', access: {kind: 'workspace', permissions: ['dashboard.read', 'knowledge.read'], expiresAt: '2027-03-01T10:00:00Z', status}, ...overrides,
});
const show = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter><TooltipProvider>{node}</TooltipProvider></MemoryRouter>);
const panel = (props: Partial<Parameters<typeof KeysPanel>[0]>) => show(<KeysPanel kind="channel" onRetry={vi.fn()} onCreate={vi.fn()} onRevoke={vi.fn()} {...props} />);

it('shows what each working key can reach, who made it and when it was used', () => {
  const html = panel({keys: [key(), key({id: 'k2', name: 'Old', createdBy: null, lastUsedAt: '2026-12-13T10:00:00Z'})]});
  expect(html).toContain('href="/channels/a%20b"');
  expect(html).toContain('Partner API');
  expect(html).toContain('ab_12345678…');
  expect(html).toContain('olive@example.com');
  expect(html).toContain('Never');
  expect(html).toContain('Not recorded');
  expect(html).toContain('aria-label="Actions for key Website"');
  expect(html).not.toContain('aria-label="Show keys"');
});

it('keeps revoked keys out of the working ones and offers to show them', () => {
  const html = panel({keys: [key(), key({id: 'k2', name: 'Leaked', revokedAt: '2026-12-14T10:00:00Z'})]});
  expect(html).toContain('aria-label="Show keys"');
  expect(html).not.toContain('Leaked');
});

it('shows who revoked a key and no way to revoke it again', () => {
  const html = show(<KeysTable keys={[key({revokedAt: '2026-12-14T10:00:00Z', revokedBy: {email: 'ada@example.com', member: false}})]} />);
  expect(html).toContain('ada@example.com');
  expect(html).toContain('No longer in this organization');
  expect(html).not.toContain('Actions for key');
});

it('says when there are none, when they are loading and when they cannot be loaded', () => {
  expect(panel({keys: []})).toContain('No API keys');
  expect(panel({})).toContain('Loading API keys');
  expect(panel({error: 'Offline'})).toContain('Could not load API keys');
  expect(panel({kind: 'workspace', keys: []})).toContain('No MCP keys');
});

it('counts the working keys a person created before they are removed', () => {
  const keys = [key(), key({id: 'k2'}), key({id: 'k3', revokedAt: 't'}), key({id: 'k4', createdBy: {email: 'max@example.com', member: true}})];
  const count = (email: string, failed = false) => show(<CreatedKeys keys={failed ? undefined : keys} failed={failed} email={email} />);
  expect(count('olive@example.com')).toContain('They created 2 channel keys that still work');
  expect(count('max@example.com')).toContain('They created 1 channel key that still works');
  expect(count('nobody@example.com')).toBe('');
  expect(count('olive@example.com', true)).toContain('Could not check');
});

it('lists keys for apps and for MCP apart, revoked ones too', () => {
  const keys = [agent('active'), key(), agent('active', {id: 'w2', name: 'Old agent', revokedAt: '2026-12-14T10:00:00Z'})];
  const [apps, mcp] = [panel({keys}), panel({keys, kind: 'workspace'})];
  expect(apps).toContain('Website');
  expect(apps).not.toContain('Claude');
  expect(apps).not.toContain('aria-label="Show keys"');
  expect(apps).not.toContain('Expires');
  expect(mcp).toContain('Claude');
  expect(mcp).not.toContain('Website');
  expect(mcp).toContain('aria-label="Show keys"');
});

it('lets only an owner create an MCP key and says so', () => {
  const button = (html: string) => html.match(/<button[^>]*>(?:(?!<\/button>).)*New key<\/button>/)![0];
  expect(button(panel({kind: 'workspace', keys: []}))).not.toContain('disabled=""');
  const html = panel({kind: 'workspace', keys: [], ownerOnly: true});
  expect(button(html)).toContain('disabled=""');
  expect(html).toContain('Only an owner can create one.');
});

it('shows what an MCP key may do, when it expires and why it stopped', () => {
  const mcp = (item: KeyEntry) => panel({kind: 'workspace', keys: [item]});
  const html = mcp(agent('active'));
  expect(html).toContain('2 of 12 permissions');
  expect(html).toContain('Mar 1, 2027');
  expect(html).not.toContain('Expired');
  expect(mcp(agent('active', {access: {kind: 'workspace', permissions: READ_ONLY, expiresAt: '2027-03-01T10:00:00Z', status: 'active'}}))).toContain('Read only');
  const forever = mcp(agent('active', {lastUsedAt: '2026-12-13T10:00:00Z', access: {kind: 'workspace', permissions: READ_ONLY, expiresAt: null, status: 'active'}}));
  expect(forever).toContain('data-label="Expires"');
  expect(forever).toContain('>Never</td>');
  expect(mcp(agent('expired'))).toContain('Expired');
  expect(mcp(agent('stopped'))).toContain('Its creator is not an owner or admin');
});

it('offers every permission and never ticks spend or visitor conversations for the person', () => {
  expect([...PERMISSION_ORDER].sort()).toEqual([...KEY_PERMISSIONS].sort());
  for (const {permissions} of Object.values(STARTING_POINTS)) {
    for (const name of ['usage.read', 'conversations.read', 'knowledge.delete']) expect(permissions).not.toContain(name);
  }
  const html = show(<PermissionList value={READ_ONLY} onChange={vi.fn()} />);
  expect(html.match(/data-state="checked"/g)!.length / 2).toBe(READ_ONLY.length);
  expect(html.match(/Select all/g)).toHaveLength(2);
  const all = show(<PermissionList value={PERMISSION_ORDER} onChange={vi.fn()} />);
  expect(all.match(/Clear all/g)).toHaveLength(2);
});

it('names the starting point that fits', () => {
  expect(startingPoint([...STARTING_POINTS.editor.permissions].reverse())).toBe('editor');
  expect(startingPoint(['dashboard.read'])).toBeUndefined();
});

it('lists what an agent changed and how it ended', () => {
  const change = {id: 'c1', tool: 'publish_draft', target: 'v2: Shorter', status: 'done' as const, createdAt: '2026-12-26T10:00:00Z'};
  const html = show(<ChangeList onRetry={vi.fn()} changes={[change, {...change, id: 'c2', status: 'started'}, {...change, id: 'c3', tool: 'newer_tool', status: 'failed'}]} />);
  for (const text of ['Published a version', 'v2: Shorter', 'Done', 'Not finished', 'Failed', 'newer_tool']) expect(html).toContain(text);
  expect(show(<ChangeList onRetry={vi.fn()} changes={[]} />)).toContain('No changes');
  expect(show(<ChangeList onRetry={vi.fn()} />)).toContain('Loading changes');
  expect(show(<ChangeList onRetry={vi.fn()} error="Offline" />)).toContain('Could not load the changes');
});

it('opens an MCP key from its row, a revoked one too', () => {
  const opens = (item: KeyEntry) => show(<KeysTable keys={[item]} onOpen={vi.fn()} />);
  for (const item of [agent('active'), agent('active', {revokedAt: '2026-12-14T10:00:00Z'})]) expect(opens(item)).toMatch(/<button[^>]*>Claude<\/button>/);
  expect(show(<KeysTable keys={[key()]} />)).not.toContain('<button');
});

it('says in a few words what a key may do, and lists it in the key itself', () => {
  expect(accessLabel(PERMISSION_ORDER)).toBe('Full access');
  expect(accessLabel(READ_ONLY)).toBe('Read only');
  expect(accessLabel(['dashboard.read'])).toBe('1 of 12 permissions');
  const html = show(<KeyFacts apiKey={agent('active')} />);
  for (const text of ['Activity, Knowledge', 'Can change</dt><dd class="mt-0.5 text-sm">Nothing', 'Mar 1, 2027', 'olive@example.com']) expect(html).toContain(text);
  expect(show(<KeyFacts apiKey={agent('active', {revokedAt: '2026-12-14T10:00:00Z'})} />)).not.toContain('Expires');
});

it('offers the steps to connect beside the MCP keys only', () => {
  expect(panel({kind: 'workspace', keys: [], onConnect: vi.fn()})).toContain('How to connect');
  expect(panel({keys: []})).not.toContain('How to connect');
});

it('says that MCP keys stop when their creator is removed, and leaves out those that already did', () => {
  const count = (keys: KeyEntry[]) => show(<CreatedKeys keys={keys} failed={false} email="olive@example.com" />);
  expect(count([agent('active'), agent('expired', {id: 'w2'})])).toContain('1 MCP key they created will stop working');
  expect(count([agent('active'), agent('expired', {id: 'w2'})])).not.toContain('channel key');
  expect(count([agent('stopped')])).toBe('');
});

it('gives an agent an address only when its key cannot be read on the way', () => {
  const site = (url: string) => new URL(url);
  expect(agentAddress('https://ask.example.com/mcp', site('http://10.0.0.5:8000/settings'))).toBe('https://ask.example.com/mcp');
  expect(agentAddress(null, site('https://ask.example.com/settings'))).toBe('https://ask.example.com/mcp');
  for (const host of ['localhost', '127.0.0.1', '[::1]']) expect(agentAddress(null, site(`http://${host}:8000/`))).toBe(`http://${host}:8000/mcp`);
  for (const url of ['http://10.0.0.5:8000/', 'http://askbase.lan/', 'http://localhost.example.com/']) expect(agentAddress(null, site(url))).toBeNull();
  const html = show(<ConnectAgent secret="abw_secret" address={null} agent="claude" onAgentChange={vi.fn()} />);
  expect(html).toContain('Set ASKBASE_PUBLIC_URL');
  expect(html).not.toContain('/mcp');
});

it('shows the steps before there is a key, and the finished command once there is one', () => {
  const steps = (secret?: string) => show(<ConnectAgent secret={secret} address="https://ask.example.com/mcp" agent="claude" onAgentChange={vi.fn()} />);
  expect(steps()).toContain('Bearer YOUR_KEY');
  expect(steps()).toContain('Replace YOUR_KEY with an MCP key.');
  expect(steps('abw_secret')).toContain('Bearer abw_secret');
  expect(steps('abw_secret')).not.toContain('YOUR_KEY');
});

it('puts the key in the Claude Code command only', () => {
  const texts = Object.values(AGENTS).map((item) => item.text('https://ask.example.com/mcp', 'abw_secret'));
  expect(texts.map((text) => text.includes('abw_secret'))).toEqual([true, false, false]);
  for (const text of texts) expect(text).toContain('https://ask.example.com/mcp');
  expect(JSON.parse(texts[2]!).mcpServers.askbase.headers.Authorization).toBe('Bearer ${env:ASKBASE_KEY}');
});
