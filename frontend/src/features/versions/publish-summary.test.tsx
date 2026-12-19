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

it('reports no impact when no enabled channel follows latest', () => {
  for (const channels of [[], [channel({versionPin: 1})], [channel({enabled: false})]]) {
    expect(renderToStaticMarkup(<ChannelImpact channels={channels} />)).toContain('No enabled channels will change');
  }
});
