import * as Tooltip from '@radix-ui/react-tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter, Route, Routes} from 'react-router';
import {beforeEach, expect, it, vi} from 'vitest';
import {channel} from '@/features/channels/channel-fixtures';
import {WidgetTestPage} from './widget-test-page';

const useChannels = vi.fn();
vi.mock('@/features/channels/use-channels', () => ({useChannels: () => useChannels()}));

beforeEach(() => {
  vi.stubGlobal('window', {location: {origin: 'https://ask.example.com'}});
  useChannels.mockReset().mockReturnValue({reload: vi.fn(), data: [
    channel({id: 'b1', kind: 'widget', name: 'Shop', enabled: true}),
    channel({id: 'b2', kind: 'widget', name: 'Off', enabled: false}),
    channel({id: 'w1', kind: 'web', name: 'Docs', enabled: true}),
  ]});
});

const render = (path: string) => renderToStaticMarkup(
  <MemoryRouter initialEntries={[path]}>
    <Tooltip.Provider><Routes><Route path="/channels/:channelId/test" element={<WidgetTestPage />} /></Routes></Tooltip.Provider>
  </MemoryRouter>,
);

it('shows the widget over the website in the address, or alone', () => {
  const html = render('/channels/b1/test?url=https://techdore.com');
  expect(html).toContain('data-assistant=&quot;b1&quot;');
  expect(html).toContain('src=&quot;https://techdore.com/&quot;');
  const alone = render('/channels/b1/test');
  expect(alone).toContain('data-assistant=&quot;b1&quot;');
  expect(alone).not.toContain('title=&quot;Website&quot;');
  expect(alone).not.toContain('role="alert"');
});

it('says what is wrong with an address it will not show, and keeps the widget', () => {
  const html = render('/channels/b1/test?url=javascript:alert(1)');
  expect(html).toContain('Enter a website address that starts with https://.');
  expect(html).toContain('value="javascript:alert(1)"');
  expect(html).not.toContain('title=&quot;Website&quot;');
  expect(html).toContain('data-assistant=&quot;b1&quot;');
});

it.each([
  ['b2', 'This widget is off'],
  ['w1', 'Widget not found'],
  ['another-organization', 'Widget not found'],
])('loads no widget for %s', (id, message) => {
  const html = render(`/channels/${id}/test?url=https://techdore.com`);
  expect(html).toContain(message);
  expect(html).not.toContain('<iframe');
});

it('loads no widget while the list is loading or failed', () => {
  useChannels.mockReturnValue({reload: vi.fn()});
  expect(render('/channels/b1/test')).toContain('Loading widget');
  useChannels.mockReturnValue({reload: vi.fn(), error: 'Offline'});
  expect(render('/channels/b1/test')).toContain('Could not load this widget');
});
