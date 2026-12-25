import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter, Route, Routes} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {channel} from '@/features/channels/channel-fixtures';
import {version} from '@/features/versions/version-fixtures';
import type {Channel, Version} from '@/lib/api';
import type {ToolCatalog} from '@/lib/api/tools';
import {TooltipProvider} from '@/ui/tooltip';
import {VersionPage} from './version-page';

const state = vi.hoisted(() => ({admin: true, versions: undefined as Version[] | undefined, channels: [] as Channel[], refreshing: false, requested: [] as unknown[]}));
const resource = {loading: false, stale: false, error: undefined, reload: vi.fn()};
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo', useIsAdmin: () => state.admin}));
vi.mock('@/features/versions/use-versions', () => ({useVersions: () => ({...resource, data: state.versions, loading: !state.versions, refreshing: state.refreshing})}));
vi.mock('@/features/channels/use-channels', () => ({useChannels: (enabled: boolean) => ({...resource, data: enabled ? state.channels : undefined})}));
vi.mock('@/lib/use-resource', () => ({useResource: (key: string | null) => {
  state.requested.push(key);
  return {...resource, data: key === null ? undefined : {connectors: [], integrations: [], web_call_limit: 3} as unknown as ToolCatalog};
}}));

const tools = {knowledge: true, web: [], webCallLimit: 3, operations: [{connectorId: 'c', connectorName: 'Create Lead', kind: 'api' as const, name: 'request', method: 'POST'}]};

function render(number: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/versions/' + number]}><TooltipProvider><Routes><Route path="/versions/:number" element={<VersionPage />} /></Routes></TooltipProvider></MemoryRouter>,
  );
}

beforeEach(() => Object.assign(state, {admin: true, versions: [version(2, {name: 'Leads', tools}), version(1)], channels: [], refreshing: false, requested: []}));

it('shows what the version froze, the channels on it and only its own tools', () => {
  state.channels = [channel({name: 'Shop', version: 2}), channel({name: 'Billing', version: 1})];
  const html = render('2');
  expect(html).toContain('Leads</h1>');
  expect(html).toContain('Latest');
  expect(html).toContain('Shop</a>');
  expect(html).not.toContain('Billing');
  expect([...html.matchAll(/aria-label="Remove ([^"]+)"/g)].map((match) => match[1])).toEqual(['Knowledge', 'Create Lead']);
  expect(html).toContain('Add tool');
  // Nothing to save until a tool changes.
  expect(html).not.toContain('Save as new version');
});

it('lets members read a version without its controls or any admin request', () => {
  state.admin = false;
  const html = render('2');
  expect(html).toContain('Create Lead: POST request');
  for (const hidden of ['Add tool', 'Remove ', 'Save as new version', 'Rename', 'Used by']) expect(html).not.toContain(hidden);
  expect(state.requested).toEqual([null]);
});

it('does not find a number outside the organization, and waits while a new version loads', () => {
  for (const number of ['9', '02', 'abc']) expect(render(number)).toContain('Version not found');
  state.refreshing = true;
  expect(render('3')).toContain('Loading version');
  state.versions = undefined;
  expect(render('2')).toContain('Loading version');
});
