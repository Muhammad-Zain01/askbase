// The app's theme. Change a colour, a corner or a font here and the whole app follows.
// Components never use hex values; they read these through Tailwind names (bg-surface, text-muted, bg-primary...).

export interface Theme {
  colors: {
    background: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    textMuted: string;
    primary: string;
    primaryText: string;
    accent: string;
    success: string;
    warning: string;
    danger: string;
  };
  radius: {sm: number; md: number; lg: number};
  fonts: {heading: string; body: string; mono: string};
}

const SANS = "'Geist Variable', Geist, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MONO = "'Geist Mono Variable', 'Geist Mono', ui-monospace, Menlo, Consolas, monospace";

/** Light: violet actions, cool neutral surfaces and dark ink. */
export const THEME: Theme = {
  colors: {
    background: '#f8f9fc',
    surface: '#ffffff',
    surfaceAlt: '#f1f2f7',
    border: '#e3e4ec',
    text: '#1b1b31',
    textMuted: '#62647a',
    primary: '#6941e8',
    primaryText: '#ffffff',
    accent: '#9360ed',
    success: '#097551',
    warning: '#985304',
    danger: '#c32e47',
  },
  radius: {sm: 7, md: 10, lg: 16},
  fonts: {heading: SANS, body: SANS, mono: MONO},
};
