import * as Tooltip from '@radix-ui/react-tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {channel} from './channel-fixtures';
import {ChannelsCard} from './channels-card';

const channels = [
  channel({id: 'a b', kind: 'web', name: 'Docs'}),
  channel({id: '2', kind: 'web', name: 'Shop', enabled: false, status: 'off', versionPin: 3, version: 3}),
  channel({id: '3', kind: 'slack', name: 'Support Slack', status: 'attention', error: 'Revoked'}),
  channel({id: '4', kind: 'gmail', name: 'Help desk', address: 'help@example.org'}),
];

const render = (url: string) => renderList(url, channels);

function renderList(url: string, list: Parameters<typeof ChannelsCard>[0]['channels']) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <Tooltip.Provider>
        <ChannelsCard channels={list} addButton={<button>Add channel</button>} pending={null} onToggle={vi.fn()} onChangeVersion={vi.fn()} onRemove={vi.fn()} />
      </Tooltip.Provider>
    </MemoryRouter>,
  );
}

it('shows every channel in a table with a link, a switch and an actions button each', () => {
  const html = render('/channels');
  expect(html).toContain('aria-label="Channels"');
  expect(html).toContain('4 channels');
  for (const name of ['Docs', 'Shop', 'Support Slack', 'Help desk']) {
    expect(html).toContain(`aria-label="${name} on"`);
    expect(html).toContain(`aria-label="Actions for ${name}"`);
  }
  expect(html).toContain('href="/channels/a%20b"');
  expect(html).toContain('Follows latest · Version 8');
  expect(html).toContain('Pinned · Version 3');
});

it('keeps Configure in the row menu only', () => {
  const html = render('/channels');
  expect(html).not.toContain('>Configure<');
  expect(html).not.toContain('aria-label="Configure');
});

it('narrows the loaded list from the address and passes that address on to a channel page', () => {
  const html = render('/channels?kind=web&status=off');
  expect(html).toContain('1 channel');
  expect(html).toContain('Shop');
  expect(html).not.toContain('Support Slack');
  expect(html).not.toContain('Docs</a>');
  expect(html).toContain('href="/channels/2"');
});

it('says when nothing matches and offers to clear the filters', () => {
  const html = render('/channels?q=zzz');
  expect(html).toContain('No matching channels');
  expect(html).toContain('Clear filters');
  expect(html).not.toContain('<table');
});

it('shows a loading state and an empty state with the one way forward', () => {
  expect(renderList('/channels', undefined)).toContain('Loading channels');
  const empty = renderList('/channels', []);
  expect(empty).toContain('No channels yet');
  expect(empty).toContain('Add channel');
  expect(empty).not.toContain('Search channels');
});

it('offers a search box and the kind and status filters once there are channels', () => {
  const html = render('/channels');
  expect(html).toContain('Search channels');
  expect(html).toContain('aria-label="Kind"');
  expect(html).toContain('aria-label="Status"');
});
