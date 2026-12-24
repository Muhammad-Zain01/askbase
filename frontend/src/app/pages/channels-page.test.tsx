import * as Tooltip from '@radix-ui/react-tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {channel} from '@/features/channels/channel-fixtures';
import {ChannelsPage} from './channels-page';

const channels = [
  channel({id: '1', kind: 'web', name: 'Docs'}),
  channel({id: '2', kind: 'slack', name: 'Support Slack', enabled: false, status: 'off'}),
];
const useChannels = vi.fn();
const useAssistant = vi.fn();

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/features/channels/use-channels', () => ({useChannels: () => useChannels()}));
vi.mock('@/features/channels/use-assistant', () => ({useAssistant: () => useAssistant()}));

beforeEach(() => {
  useChannels.mockReset().mockReturnValue({data: channels, error: undefined, reload: vi.fn()});
  useAssistant.mockReset().mockReturnValue({data: undefined, error: undefined, reload: vi.fn()});
});

function render(url: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <Tooltip.Provider>
        <ChannelsPage />
      </Tooltip.Provider>
    </MemoryRouter>,
  );
}

it('loads the channels once and filters that list for every search, kind and status', () => {
  for (const url of ['/channels', '/channels?q=docs', '/channels?kind=slack&status=off']) {
    useChannels.mockClear();
    render(url);
    expect(useChannels).toHaveBeenCalledTimes(1);
  }
  const html = render('/channels?kind=slack');
  expect(html).toContain('Support Slack');
  expect(html).not.toContain('>Docs<');
});

it('starts with the drawers closed and uses channel page links for configuration', () => {
  const html = render('/channels');
  expect(html).toContain('href="/channels/1"');
  expect(html).not.toContain('>Configure<');
  expect(html).not.toMatch(/#(web|api|slack|gmail|telegram)\b/);
  expect(html).not.toContain('role="dialog"');
});

it('offers one Add channel drawer trigger in both the empty and populated lists', () => {
  for (const data of [[], channels]) {
    useChannels.mockReturnValue({data, error: undefined, reload: vi.fn()});
    const html = render('/channels');
    expect(html.match(/Add channel<\/button>/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*aria-haspopup="dialog"[^>]*>(?:(?!<\/button>).)*Add channel/s);
  }
});

it('warns while there is no version to turn a channel on with', () => {
  useChannels.mockReturnValue({data: [channel({id: '1', version: null, enabled: false, status: 'off'})], error: undefined, reload: vi.fn()});
  const html = render('/channels');
  expect(html).toContain('Publish a version before turning a channel on.');
  expect(html).toMatch(/<button[^>]*role="switch"[^>]*disabled=""/);
});

it('shows a loading table and an Add channel button that waits for the list', () => {
  useChannels.mockReturnValue({data: undefined, error: undefined, reload: vi.fn()});
  const html = render('/channels');
  expect(html).toContain('Loading channels');
  expect(html).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Add channel/s);
});

it('shows why the list could not load, with a way to try again', () => {
  useChannels.mockReturnValue({data: undefined, error: 'Server unavailable', reload: vi.fn()});
  const html = render('/channels');
  expect(html).toContain('Could not load channels');
  expect(html).toContain('Server unavailable');
  expect(html).not.toContain('aria-label="Channels"');
});
