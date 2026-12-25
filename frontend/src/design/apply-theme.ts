import type {Theme} from './themes';

/** Writes the theme's palette, corners and fonts into CSS variables, which index.css maps to Tailwind names. */
export function applyTheme(root: HTMLElement, theme: Theme) {
  const {colors, radius, fonts} = theme;
  const set = (name: string, value: string) => root.style.setProperty(`--${name}`, value);
  set('desk', colors.desk);
  set('background', colors.background);
  set('surface', colors.surface);
  set('surface-alt', colors.surfaceAlt);
  set('border', colors.border);
  set('text', colors.text);
  set('text-muted', colors.textMuted);
  set('primary', colors.primary);
  set('primary-text', colors.primaryText);
  set('accent', colors.accent);
  set('success', colors.success);
  set('warning', colors.warning);
  set('danger', colors.danger);
  set('night', colors.night);
  set('r-sm', `${radius.sm}px`);
  set('r-md', `${radius.md}px`);
  set('r-lg', `${radius.lg}px`);
  set('r-xl', `${radius.xl}px`);
  set('r-2xl', `${radius['2xl']}px`);
  set('f-heading', fonts.heading);
  set('f-body', fonts.body);
  set('f-mono', fonts.mono);
}
