import {describe, expect, it} from 'vitest';
import {CHAT_COLORS} from '@/design/themes';
import {chatTheme, contrast, parseColor, readableOnWhite} from './chat-theme';

const theme = (color: Parameters<typeof chatTheme>[0]) => chatTheme(color) as Record<string, string>;

describe('the visitor accent', () => {
  it('leaves every preset as it is, with white text', () => {
    for (const [name, hex] of Object.entries(CHAT_COLORS)) {
      expect(theme(name as keyof typeof CHAT_COLORS)).toEqual({'--primary': hex, '--primary-text': '#ffffff', '--primary-ink': hex, '--accent': hex, '--lit': hex, '--shade': hex});
    }
  });

  it('puts black on a light color and uses a darker shade of it on white', () => {
    const yellow = theme('#ffd400');
    expect(yellow['--primary']).toBe('#ffd400');
    expect(yellow['--primary-text']).toBe('#000000');
    expect(yellow['--primary-ink']).not.toBe('#ffd400');
  });

  it('stays readable for any color', () => {
    const steps = ['00', '33', '66', '99', 'cc', 'ff'];
    for (const r of steps) for (const g of steps) for (const b of steps) {
      const colors = theme(`#${r}${g}${b}`);
      expect(contrast(colors['--primary']!, colors['--primary-text']!)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(readableOnWhite(`#${r}${g}${b}`), '#ffffff')).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each([['#1D4ED8', '#1d4ed8'], [' 1d4ed8 ', '#1d4ed8'], ['#fa0', '#ffaa00']])('reads %s', (text, hex) => expect(parseColor(text)).toBe(hex));
  it.each(['', '#', '#12', '#12345', 'red', '#1d4ed8ff', 'url(x)', '#1d4ed8;top:0'])('refuses %j', (text) => expect(parseColor(text)).toBeNull());
});
