import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {channel} from '@/features/channels/channel-fixtures';
import {ChannelImpact} from './publish-summary';

it('separates immediate changes from inactive followers and pinned channels', () => {
  const html = renderToStaticMarkup(<ChannelImpact channels={[
    channel({name: 'Shop'}), channel({name: 'Support', enabled: false}), channel({name: 'Billing', versionPin: 2}),
  ]} />);
  expect(html).toContain('Move immediately</p><p>Shop</p>');
  expect(html).toContain('Follow latest when switched on · Support');
  expect(html).toContain('Stay pinned · Billing (#2)');
});

it('counts pinned channels that move with the new version', () => {
  const shop = channel({id: 'a', name: 'Shop', versionPin: 2}), support = channel({id: 'b', name: 'Support', versionPin: 2, enabled: false});
  const html = renderToStaticMarkup(<ChannelImpact channels={[shop, support, channel({id: 'c', name: 'Billing', versionPin: 1})]} moving={[shop, support]} />);
  expect(html).toContain('Move immediately</p><p>Shop</p>');
  expect(html).toContain('Use it when switched on · Support');
  expect(html).toContain('Stay pinned · Billing (#1)');
});

it('reports no impact when no enabled channel follows latest', () => {
  for (const channels of [[], [channel({versionPin: 1})], [channel({enabled: false})]]) {
    expect(renderToStaticMarkup(<ChannelImpact channels={channels} />)).toContain('No enabled channels will change');
  }
});
