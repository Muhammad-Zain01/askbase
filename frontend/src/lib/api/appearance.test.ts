import {expect, it} from 'vitest';
import {validHeaderUrl, WidgetAppearanceSchema} from './appearance';

it.each(['javascript:alert(1)', 'data:text/html,test', 'https://host:65536/', 'https:///host', 'http://unsafe',
  'https://host\\test', 'https://a.com@b.com/', 'https://a.com/\n', 'https://a.com/a b', '//host', 'https://host/' + 'a'.repeat(1024)])(
  'blocks unsafe or mistyped header URL %s', value => expect(validHeaderUrl(value)).toBe(false),
);

it('accepts a bounded list of HTTPS links and rejects unknown settings', () => {
  const link = {label: 'Contact', url: 'https://example.org/contact?q=help#email'};
  const appearance = {header: 'solid', icon: 'chat', color: 'ink', shape: 'circle', side: 'left', links: [link], spacing: 0, button_radius: 20, panel_radius: 32};
  expect(WidgetAppearanceSchema.parse(appearance)).toEqual(appearance);
  for (const changes of [{color: 'red'}, {color: '#FFD400'}, {color: '#ffd400;top:0'}, {side: 'top'}, {links: [link, link, link]}, {links: [{...link, label: ' '}]}, {spacing: 65}, {button_radius: 21}, {panel_radius: 33}, {spacing: 1.5}, {spacing: -1}]) {
    expect(WidgetAppearanceSchema.safeParse({...appearance, ...changes}).success).toBe(false);
  }
});

it('gives a widget saved before its sizes existed the look it had', () => {
  const saved = {header: 'solid', icon: 'chat', color: 'ink', shape: 'rounded', side: 'right', links: []};
  expect(WidgetAppearanceSchema.parse(saved)).toEqual({...saved, spacing: 16, button_radius: 6, panel_radius: 6});
});

it('accepts a custom color', () => {
  const saved = {header: 'solid', icon: 'chat', color: '#ffd400', shape: 'circle', side: 'left', links: [], spacing: 0, button_radius: 20, panel_radius: 32};
  expect(WidgetAppearanceSchema.parse(saved)).toEqual(saved);
});
