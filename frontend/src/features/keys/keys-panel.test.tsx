import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {CreatedKeys} from '@/features/team/remove-member';
import type {KeyEntry} from '@/lib/api';
import {TooltipProvider} from '@/ui/tooltip';
import {KeysPanel} from './api-keys';
import {KeysTable} from './keys-table';

const key = (overrides: Partial<KeyEntry> = {}): KeyEntry => ({
  id: 'k1', name: 'Website', prefix: 'ab_12345678', createdAt: '2026-12-12T10:00:00Z', createdBy: {email: 'olive@example.com', member: true},
  lastUsedAt: null, access: {kind: 'channel', channelId: 'a b', channelName: 'Partner API', channelKind: 'api'}, revokedAt: null, revokedBy: null, ...overrides,
});
const show = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter><TooltipProvider>{node}</TooltipProvider></MemoryRouter>);
const panel = (props: Partial<Parameters<typeof KeysPanel>[0]>) => show(<KeysPanel onRetry={vi.fn()} onCreate={vi.fn()} onRevoke={vi.fn()} {...props} />);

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
});

it('counts the working keys a person created before they are removed', () => {
  const keys = [key(), key({id: 'k2'}), key({id: 'k3', revokedAt: 't'}), key({id: 'k4', createdBy: {email: 'max@example.com', member: true}})];
  const count = (email: string, failed = false) => show(<CreatedKeys keys={failed ? undefined : keys} failed={failed} email={email} />);
  expect(count('olive@example.com')).toContain('They created 2 API keys that still work');
  expect(count('max@example.com')).toContain('They created 1 API key that still works');
  expect(count('nobody@example.com')).toBe('');
  expect(count('olive@example.com', true)).toContain('Could not check');
});
