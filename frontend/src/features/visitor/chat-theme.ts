import type {CSSProperties} from 'react';
import {CHAT_COLORS} from '@/design/themes';
import type {ChatAppearance} from '@/lib/api/appearance';

export function chatTheme(color: ChatAppearance['color']) {
  return {'--primary': CHAT_COLORS[color], '--accent': CHAT_COLORS[color]} as CSSProperties;
}
