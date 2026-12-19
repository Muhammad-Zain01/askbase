import {expect, it} from 'vitest';
import {validHeaderUrl, WidgetAppearanceSchema} from './appearance';

it.each(['javascript:alert(1)', 'data:text/html,test', 'https://host:65536/', 'https:///host', 'http://unsafe',
  'https://host\\test', 'https://a.com@b.com/', 'https://a.com/\n', 'https://a.com/a b', '//host', 'https://host/' + 'a'.repeat(1024)])(
  'blocks unsafe or mistyped header URL %s', value => expect(validHeaderUrl(value)).toBe(false),
);

it('accepts a bounded list of HTTPS links and rejects unknown settings', () => {
  const link = {label: 'Contact', url: 'https://example.org/contact?q=help#email'};
  const appearance = {header: 'solid', icon: 'chat', color: 'ink', shape: 'circle', side: 'left', links: [link]};
  expect(WidgetAppearanceSchema.parse(appearance)).toEqual(appearance);
  for (const changes of [{color: 'red'}, {side: 'top'}, {links: [link, link, link]}, {links: [{...link, label: ' '}]}]) {
    expect(WidgetAppearanceSchema.safeParse({...appearance, ...changes}).success).toBe(false);
  }
});
