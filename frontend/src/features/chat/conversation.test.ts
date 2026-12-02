import {describe, expect, it} from 'vitest';
import type {Citation} from '@/lib/api';
import {splitCitationMarkers} from './conversation';

describe('splitCitationMarkers', () => {
  const source = (id: number): Citation => ({id, filename: 'a.md', page: null, chunk: id, text: '', score: 0.5});

  it('replaces markers that match a citation and keeps the text around them', () => {
    const first = source(1);
    const second = source(2);
    expect(splitCitationMarkers('Links last 48 hours [1]. Resend them [2].', [first, second])).toEqual(['Links last 48 hours ', first, '. Resend them ', second, '.']);
  });

  it('leaves unknown markers as text', () => {
    expect(splitCitationMarkers('See [3] and [x].', [source(1)])).toEqual(['See [3] and [x].']);
  });
});
