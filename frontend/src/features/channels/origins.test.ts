import {describe, expect, it} from 'vitest';
import {websiteFields} from '@/features/settings/website-fields';
import {checkOrigins, normalizeOrigin, sameOrigins} from './origins';

describe('origins', () => {
  it('accepts a scheme, a host and an optional port', () => {
    expect(normalizeOrigin('https://Example.com')).toBe('https://example.com');
    expect(normalizeOrigin(' http://localhost:3000/ ')).toBe('http://localhost:3000');
  });

  it('refuses anything else', () => {
    for (const value of ['example.com', '*', 'ftp://example.com', 'https://example.com/chat', 'https://example.com?a=1', 'https://user@example.com', 'javascript:alert(1)', 'https://*.example.org', 'https://one.org,https://two.org', 'https://one.org;child-src', 'https://site.example https://other.example']) {
      expect(normalizeOrigin(value), value).toBeNull();
    }
  });

  it('ignores blank and duplicate rows and lets the user remove the last website', () => {
    expect(checkOrigins(websiteFields(['https://example.com', '', 'https://EXAMPLE.com/']))).toEqual({origins: ['https://example.com']});
    expect(checkOrigins(websiteFields([]))).toEqual({origins: []});
  });

  it('limits the list and refuses a bad row', () => {
    expect(checkOrigins(websiteFields(['example.com'])).error).toBeDefined();
    expect(checkOrigins(websiteFields(Array.from({length: 21}, (_, n) => `https://s${n}.com`))).error).toBeDefined();
  });

  it('compares lists in order', () => {
    expect(sameOrigins(['a'], ['a'])).toBe(true);
    expect(sameOrigins(['a', 'b'], ['b', 'a'])).toBe(false);
  });
});
