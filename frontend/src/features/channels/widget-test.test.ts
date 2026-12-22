import {describe, expect, it} from 'vitest';
import {widgetTestPath} from './channel-path';
import {testDocument, testWebsite} from './widget-test';

describe('the website behind a tested widget', () => {
  it.each([
    ['https://techdore.com', 'https://techdore.com/'],
    [' techdore.com/pricing?a=1 ', 'https://techdore.com/pricing?a=1'],
    ['http://localhost:3000', 'http://localhost:3000/'],
    ['localhost:3000/shop', 'http://localhost:3000/shop'],
  ])('accepts %s', (value, expected) => expect(testWebsite(value)).toBe(expected));

  it.each(['', 'shop', 'http://techdore.com', 'javascript:alert(1)', 'javascript://x.com/%0aalert(1)', 'data:text/html,x', 'file:///etc/hosts',
    'https://user:pass@techdore.com', 'https://a b.com', 'https://techdore.com\\@evil.com'])('refuses %j', (value) => expect(testWebsite(value)).toBeNull());

  it('carries the website in the address of the page', () => {
    expect(widgetTestPath('b1')).toBe('/channels/b1/test');
    expect(widgetTestPath('b1', 'https://techdore.com/?a=1&b=2')).toBe('/channels/b1/test?url=https%3A%2F%2Ftechdore.com%2F%3Fa%3D1%26b%3D2');
  });
});

describe('the test document', () => {
  const snippet = '<script src="https://ask.example.com/askbase-widget.js" data-assistant="b1" defer></script>';

  it('holds the real embed code, over a website that cannot navigate this page', () => {
    const page = testDocument('b1', 'https://techdore.com/?a=1&b="><script>', 'https://ask.example.com');
    expect(page).toContain(snippet);
    expect(page).toContain('src="https://techdore.com/?a=1&amp;b=&quot;>&lt;script>"');
    expect(page).toContain('referrerpolicy="no-referrer"');
    expect(page).not.toContain('allow-top-navigation');
  });

  it('has only the widget without a website', () => {
    const page = testDocument('b1', null, 'https://ask.example.com');
    expect(page).toContain(snippet);
    expect(page).not.toContain('<iframe');
  });
});
