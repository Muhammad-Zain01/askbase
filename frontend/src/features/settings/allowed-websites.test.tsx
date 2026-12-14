import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {AllowedWebsites} from './allowed-websites';
import {websiteFields, websiteList, websiteOrigin} from './website-fields';

function render(enabled: boolean, origins: string[]) {
  return renderToStaticMarkup(
    <AllowedWebsites enabled={enabled} toggle={() => {}} fields={websiteFields(origins)} onChange={() => {}} />,
  );
}

it('hides saved entries while off and shows one removable field per site while on', () => {
  const sites = ['https://example.org', 'https://docs.example.org'];
  const off = render(false, sites);
  expect(off).toContain('aria-checked="false"');
  expect(off).not.toContain('<input');
  const on = render(true, sites);
  expect(on).toContain('aria-checked="true"');
  expect(on.match(/type="url"/g)).toHaveLength(2);
  expect(on).toContain('Remove website 2');
  expect(on).toContain('Add website');
  expect(render(true, []).match(/type="url"/g)).toHaveLength(1);
});

it('normalizes a single exact HTTPS origin per field', () => {
  expect(websiteOrigin(' HTTPS://EXAMPLE.org:443/ ')).toBe('https://example.org');
  for (const value of ['http://example.org', 'https://example.org/path', 'https://*.example.org',
    'https://one.org,https://two.org', 'https://example.org?x=1', 'https://example.org#part']) {
    expect(websiteOrigin(value)).toBeNull();
  }
});

it('requires a valid website when enabled and drops empty rows and duplicates', () => {
  expect(websiteList(websiteFields([])).invalid).toBe(true);
  expect(websiteList(websiteFields(['https://example.org', 'bad'])).invalid).toBe(true);
  expect(websiteList(websiteFields(['https://example.org', '', 'https://EXAMPLE.ORG/']))).toEqual({
    invalid: false,
    origins: ['https://example.org'],
  });
});
