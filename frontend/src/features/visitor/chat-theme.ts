import type {CSSProperties} from 'react';
import {CHAT_COLORS, CHAT_FOREGROUNDS} from '@/design/themes';
import type {ChatAppearance} from '@/lib/api/appearance';

type Color = ChatAppearance['color'];

/** WCAG AA for text. White or black reaches it on every color. */
const READABLE = 4.5;

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export const isPreset = (color: string): color is keyof typeof CHAT_COLORS => Object.hasOwn(CHAT_COLORS, color);

/** The #rrggbb of a preset or a custom color. */
export const colorHex = (color: Color): string => (isPreset(color) ? CHAT_COLORS[color] : color);

/** `#1d4ed8` for what a person types or pastes: with or without the #, in capitals, or three digits. Otherwise null. */
export function parseColor(text: string): `#${string}` | null {
  const digits = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(text.trim())?.[1]?.toLowerCase();
  if (!digits) return null;
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join('') : digits}`;
}

/** The color itself when it is easy to read on white, or else the nearest darker shade that is. */
export function readableOnWhite(hex: string): string {
  let shade = hex;
  for (let kept = 0.96; contrast(shade, CHAT_FOREGROUNDS.light) < READABLE; kept -= 0.04) {
    shade = '#' + channels(hex).map((value) => Math.floor(value * kept).toString(16).padStart(2, '0')).join('');
  }
  return shade;
}

export function chatTheme(color: Color) {
  const fill = colorHex(color);
  const ink = readableOnWhite(fill);
  return {
    '--primary': fill,
    '--primary-text': contrast(fill, CHAT_FOREGROUNDS.light) >= READABLE ? CHAT_FOREGROUNDS.light : CHAT_FOREGROUNDS.dark,
    '--primary-ink': ink,
    '--accent': ink,
    // An owner's color stays flat: a gradient could make the text on it hard to read.
    '--lit': fill,
    '--shade': fill,
  } as CSSProperties;
}
