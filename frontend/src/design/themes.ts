// The app's theme. Change a colour, a corner or a font here and the whole app follows.
// Components never use hex values; they read these through Tailwind names (bg-surface, text-muted, bg-primary...).

export interface Theme {
  colors: {
    /** The app canvas behind the sidebar and the content panel. */
    background: string;
    /** Panels, cards, tables, inputs and menus. */
    surface: string;
    /** Table headers, code blocks, quiet fills inside a surface. */
    surfaceAlt: string;
    border: string;
    text: string;
    textMuted: string;
    /** Primary keys, the brand mark, count pills and the current step. */
    primary: string;
    primaryText: string;
    /** Focus rings, text selection and the input focus border. */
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

/** Light and minimal: white surfaces, blue primary keys, ink text, hairline borders, tight corners. */
export const THEME: Theme = {
  colors: {
    background: '#f7f7f8',
    surface: '#ffffff',
    surfaceAlt: '#fafafa',
    border: '#ececee',
    text: '#141416',
    textMuted: '#6e6e76',
    primary: '#2b5fe3',
    primaryText: '#ffffff',
    accent: '#2b5fe3',
    success: '#15803d',
    warning: '#a16207',
    danger: '#d92d3f',
  },
  radius: {sm: 3, md: 4, lg: 6},
  fonts: {heading: SANS, body: SANS, mono: MONO},
};
