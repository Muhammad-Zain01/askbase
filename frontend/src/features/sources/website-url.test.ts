import {describe, expect, it} from 'vitest';
import {shortUrl, validWebsiteUrl} from './website-url';

describe('validWebsiteUrl', () => {
  it.each([
    'https://example.com/docs?q=a%20b#section',
    ' HTTP://example.com:80/ ',
    'https://bücher.example/',
    'https://example.com./',
    'https://[2606:4700:4700::1111]/',
  ])('accepts %s', (value) => {
    expect(validWebsiteUrl(value)).toBe(true);
  });

  it.each([
    '',
    'example.com',
    'ftp://example.com',
    'https://',
    'https:///example.com',
    'https://example',
    'https://bad..example',
    'https://example.com/a b',
    'https://example.com/a\u0001b',
    'https://example.com\\docs',
    'https://%65xample.com/',
    'https://user:password@example.com',
    'https://@example.com',
    'https://example.com:8443/',
  ])('rejects %s', (value) => {
    expect(validWebsiteUrl(value)).toBe(false);
  });
});

it.each([
  ['https://example.com/', 'example.com'], ['http://example.com/docs/a?b=/', 'example.com/docs/a?b=/'], ['https://example.com/docs', 'example.com/docs'],
])('shortens %s to %s', (url, short) => {
  expect(shortUrl(url)).toBe(short);
});
