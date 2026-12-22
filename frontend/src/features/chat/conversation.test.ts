import {describe, expect, it} from 'vitest';
import {withoutMarkers} from './conversation';

describe('withoutMarkers', () => {
  it('removes markers anywhere in the answer with the space before them', () => {
    expect(withoutMarkers('Links last 48 hours [1]. Resend them [2].\n\n- Item [3][5][6]\n\nWhat next?')).toBe('Links last 48 hours. Resend them.\n\n- Item\n\nWhat next?');
  });

  it('keeps years, links and other brackets', () => {
    const text = 'Since [2024], see [1](https://example.org) and [x].';
    expect(withoutMarkers(text)).toBe(text);
  });
});
