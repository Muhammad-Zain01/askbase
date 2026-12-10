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

/** Light: cool white, navy ink, a blue primary. */
export const THEME: Theme = {
  colors: {
    background: '#f7f8fa',
    surface: '#ffffff',
    surfaceAlt: '#eef0f4',
    border: '#e4e6ec',
    text: '#0d1126',
    textMuted: '#555c73',
    primary: '#3045ff',
    primaryText: '#ffffff',
    accent: '#ff7a45',
    success: '#15865a',
    warning: '#b87503',
    danger: '#d23b43',
  },
  radius: {sm: 6, md: 8, lg: 12},
  fonts: {heading: SANS, body: SANS, mono: MONO},
};
