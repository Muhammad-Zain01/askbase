import * as Tooltip from '@radix-ui/react-tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter, Route, Routes} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {channel} from '@/features/channels/channel-fixtures';
import {ChannelPage} from './channel-page';

const useChannels = vi.fn();

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo', useOrganizations: () => ({current: {id: 'demo', name: 'Shop'}})}));
vi.mock('@/features/channels/use-channels', () => ({useChannels: () => useChannels()}));
vi.mock('@/features/channels/change-version-dialog', () => ({ChangeVersionDialog: () => null}));

const channels = [
  channel({id: 'w1', kind: 'web', name: 'Docs', instructions: 'Be brief.'}),
  channel({id: 'b1', kind: 'widget', name: 'Shop'}),
  channel({id: 'a1', kind: 'api', name: 'Backend'}),
  channel({id: 'v1', kind: 'vapi', name: 'Phone'}),
  channel({id: 's1', kind: 'slack', name: 'Support Slack', webhookUrl: 'https://ask.example.com/api/v1/channels/s1/webhook'}),
  channel({id: 'g1', kind: 'gmail', name: 'Help desk', address: 'help@example.org'}),
  channel({id: 't1', kind: 'telegram', name: 'Bot'}),
];

beforeEach(() => {
  vi.stubGlobal('window', {location: {origin: 'https://ask.example.com'}});
  useChannels.mockReset().mockReturnValue({data: channels, error: undefined, reload: vi.fn()});
});

function render(path: string, state?: unknown) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[{pathname: path, state}]}>
      <Tooltip.Provider>
        <Routes><Route path="/channels/:channelId" element={<ChannelPage />} /></Routes>
      </Tooltip.Provider>
    </MemoryRouter>,
  );
}

const regions = (html: string) => [...html.matchAll(/<section aria-label="([^"]+)"/g)].map((match) => match[1]);

it.each([
  ['w1', ['Status', 'Version', 'Name', 'Instructions', 'Appearance', 'Hosted page']],
  ['b1', ['Status', 'Version', 'Name', 'Instructions', 'Appearance', 'Install widget', 'Allowed websites']],
  ['a1', ['Status', 'Version', 'Name', 'Instructions', 'Endpoint', 'API keys']],
  ['v1', ['Status', 'Version', 'Name', 'Instructions', 'Connection', 'API keys', 'Messages', 'Daily limit', 'Set up in Vapi']],
  ['s1', ['Status', 'Version', 'Name', 'Instructions', 'Set up in Slack', 'Allowed people', 'Credentials', 'Connection test']],
  ['g1', ['Status', 'Version', 'Name', 'Instructions', 'Account', 'Addresses to answer', 'Sender name', 'Allowed senders', 'Credentials', 'Connection test']],
  ['t1', ['Status', 'Version', 'Name', 'Instructions', 'Bot', 'Allowed people', 'Credentials', 'Connection test']],
])('shows the common sections and then those of the kind for %s', (id, expected) => {
  expect(regions(render(`/channels/${id}`))).toEqual(expected);
});

it.each([
  ['w1', ['Public title', 'Welcome message']],
  ['b1', ['Widget title', 'Welcome message', 'Allowed websites']],
  ['a1', []],
  ['v1', ['Greeting', 'While looking something up', 'Answers in 24 hours']],
  ['s1', ['Allowed Slack users']],
  ['g1', ['Your addresses', 'Sender name', 'Allowed senders']],
  ['t1', ['Allowed Telegram users']],
])('marks only optional fields beside their labels on %s', (id, extra) => {
  const html = render(`/channels/${id}`);
  const labels = [...html.matchAll(/<label[^>]*>([^<]+)<\/label><span[^>]*>Optional<\/span>/g)].map((match) => match[1]);
  expect(labels.sort()).toEqual(['Instructions for this channel', ...extra].sort());
  expect(html).not.toContain('Optional.');
});

it.each([
  ['w1', ['General', 'Instructions', 'Appearance', 'Share']],
  ['b1', ['General', 'Instructions', 'Appearance', 'Install']],
  ['a1', ['General', 'Instructions', 'API access']],
  ['v1', ['General', 'Instructions', 'Vapi']],
  ['s1', ['General', 'Instructions', 'Slack']],
  ['g1', ['General', 'Instructions', 'Gmail']],
  ['t1', ['General', 'Instructions', 'Telegram']],
])('splits %s into tabs', (id, expected) => {
  const tabs = [...render(`/channels/${id}`).matchAll(/role="tab"[^>]*>([^<]+)</g)].map((match) => match[1]);
  expect(tabs).toEqual(expected);
});

it('gives every section that saves its own Save button, and none to the rest', () => {
  const html = render('/channels/s1');
  expect(html.match(/Save changes/g)).toHaveLength(4);
  expect(render('/channels/a1').match(/Save changes/g)).toHaveLength(2);
  expect(render('/channels/w1').match(/Save changes/g)).toHaveLength(3);
});

it('starts every section clean, so no save is offered until something changes', () => {
  const html = render('/channels/w1');
  expect(html).not.toContain('Unsaved changes');
  expect(html).not.toContain('Discard changes');
  expect(html.match(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Save changes/gs)).toHaveLength(3);
});

it('shows the channel with its name, kind and saved values', () => {
  const html = render('/channels/w1');
  expect(html).toContain('<h1');
  expect(html).toContain('Docs');
  expect(html).toContain('Web chat · Standalone chat page');
  expect(html).toContain('Be brief.');
  expect(html).not.toContain('Embed code');
  const widget = render('/channels/b1');
  expect(widget).toContain('askbase-widget.js');
  expect(widget).not.toContain('Hosted link');
  expect(widget).not.toContain('Public title');
  for (const view of [html, widget]) {
    for (const label of ['Preview', 'Accent color', 'Icon', 'Header links', 'Welcome message']) expect(view).toContain(label);
  }
  for (const label of ['Button shape', 'Button position', 'Widget title']) {
    expect(widget).toContain(label);
    expect(html).not.toContain(label);
  }
  expect(html).toContain('https://ask.example.com/a/w1');
  expect(render('/channels/s1')).toContain('/api/v1/channels/s1/webhook');
  expect(render('/channels/g1')).toContain('help@example.org');
});

it('says a channel is not found for an unknown id, which is how another organization\'s id looks', () => {
  const html = render('/channels/not-mine');
  expect(html).toContain('Channel not found');
  expect(html).not.toContain('<section');
  expect(html).not.toContain('Remove channel');
});

it('shows a loading state, then an error with a way to try again', () => {
  useChannels.mockReturnValue({data: undefined, error: undefined, reload: vi.fn()});
  expect(render('/channels/w1')).toContain('Loading channel');
  useChannels.mockReturnValue({data: undefined, error: 'Server unavailable', reload: vi.fn()});
  const html = render('/channels/w1');
  expect(html).toContain('Could not load this channel');
  expect(html).toContain('Try again');
});

it('returns to the table with the filters it was opened from, and only those', () => {
  expect(render('/channels/w1', {search: '?kind=web&q=docs'})).toContain('href="/channels?kind=web&amp;q=docs"');
  expect(render('/channels/w1')).toContain('href="/channels"');
  expect(render('/channels/w1', {search: 'https://evil.example'})).toContain('href="/channels"');
});

it('offers to turn a channel on only once a version exists', () => {
  useChannels.mockReturnValue({data: [channel({id: 'w1', version: null, enabled: false, status: 'off'})], error: undefined, reload: vi.fn()});
  const html = render('/channels/w1');
  expect(html).toContain('Publish a version');
  expect(html).toMatch(/<button[^>]*role="switch"[^>]*disabled=""/);
});

it('identifies a migrated widget that still serves existing embed codes', () => {
  expect(render('/channels/b1')).not.toContain('Existing embed codes');
  useChannels.mockReturnValue({data: [channel({id: 'b1', kind: 'widget', acceptsLegacyEmbed: true})], reload: vi.fn()});
  expect(render('/channels/b1')).toContain('Existing embed codes');
});

it('offers the test page, sizes and position for a widget only', () => {
  const controls = ['Open test page', 'Distance from corner', 'Button roundness', 'Chat box roundness'];
  const widget = render('/channels/b1');
  for (const control of controls) {
    expect(widget).toContain(control);
    expect(render('/channels/w1')).not.toContain(control);
  }
  expect([...widget.matchAll(/aria-valuetext="([^"]+)"/g)].map((match) => match[1])).toEqual(['16 px', '6 px', '6 px']);
  const appearance = {header: 'plain', icon: 'chat', color: 'blue', links: [], side: 'left', shape: 'circle', spacing: 40, button_radius: 12, panel_radius: 24};
  useChannels.mockReturnValue({data: [channel({id: 'b1', kind: 'widget', name: 'Shop', appearance})]});
  expect([...render('/channels/b1').matchAll(/aria-valuetext="([^"]+)"/g)].map((match) => match[1])).toEqual(['40 px', 'Circle', '24 px']);
});

it('shows the color picker only for a custom color, on a Web chat and a Widget', () => {
  expect(render('/channels/b1')).not.toContain('Custom color');
  const appearance = {header: 'plain', icon: 'chat', color: '#ffd400', links: [], side: 'left', shape: 'circle', spacing: 16, button_radius: 6, panel_radius: 6};
  useChannels.mockReturnValue({data: [channel({id: 'b1', kind: 'widget', name: 'Shop', appearance}), channel({id: 'w1', kind: 'web', name: 'Docs', appearance})]});
  for (const id of ['b1', 'w1']) {
    const html = render(`/channels/${id}`);
    expect(html).toContain('Custom color');
    expect(html).toMatch(/<input type="color"[^>]*value="#ffd400"/);
  }
});

it('gives Vapi its address and says what callers hear, and shows no address that cannot work', () => {
  const page = (fields: Record<string, unknown>) => {
    useChannels.mockReturnValue({data: [channel({id: 'v1', kind: 'vapi', name: 'Phone', ...fields})], error: undefined, reload: vi.fn()});
    return render('/channels/v1');
  };
  const used = {id: 'k', name: 'Vapi', prefix: 'ab_1', createdAt: '2026-12-12T10:00:00Z', createdBy: null, lastUsedAt: '2026-12-13T10:00:00Z'};
  expect(page({})).toContain('value="https://ask.example.com/api/v1/vapi"');
  expect(page({})).toContain('Waiting for the first call');
  expect(page({keys: [used]})).toContain('Callers get answers now');
  expect(page({enabled: false, status: 'off'})).toContain('Paused. Callers hear your paused message');
  const local = page({endpointUrl: null});
  expect(local).toContain('Set ASKBASE_PUBLIC_URL');
  expect(local).not.toContain('Custom LLM URL');
  expect(page({greeting: 'Hello from the shop'}).match(/value="Hello from the shop"/g)).toHaveLength(1);
});
