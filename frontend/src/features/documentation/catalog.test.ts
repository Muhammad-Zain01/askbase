import {describe, expect, it} from 'vitest';
import {findTopics, pages} from './catalog';

describe('documentation catalog', () => {
  it('has unique slugs and unique section ids per page', () => {
    expect(new Set(pages.map(page => page.slug)).size).toBe(pages.length);
    for (const page of pages) expect(new Set(page.sections.map(section => section.id)).size).toBe(page.sections.length);
  });

  it('finds topics by section title and ignores case', () => {
    expect(findTopics('RATE LIMITS').map(page => page.slug)).toContain('api/rate-limits');
    expect(findTopics('')).toHaveLength(pages.length);
    expect(findTopics('zzz-nothing')).toEqual([]);
  });
});
