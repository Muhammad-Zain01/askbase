// The app's theme. Change a colour, a corner or a font here and the whole app follows.
// Components never use hex values; they read these through Tailwind names (bg-surface, text-muted, bg-primary...).

export interface Theme {
  colors: {
    /** Behind the workspace: the sidebar, the top bar and the page float on it. */
    desk: string;
    /** The sidebar, the top bar, the Dashboard behind its cards, and the canvas of the sign-in and setup pages. */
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
    /** The dark cards. Their glow is mixed from this and the primary. */
    night: string;
  };
  radius: {sm: number; md: number; lg: number; xl: number; '2xl': number};
  fonts: {heading: string; body: string; mono: string};
}

const SANS = "'Geist Variable', Geist, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const MONO = "'Geist Mono Variable', 'Geist Mono', ui-monospace, Menlo, Consolas, monospace";

/** Light and minimal: white surfaces on a cool canvas, indigo primary, ink text, hairline borders, soft corners. */
export const THEME: Theme = {
  colors: {
    desk: '#e8eaef',
    background: '#f6f7f9',
    surface: '#ffffff',
    surfaceAlt: '#f9fafb',
    border: '#e7e8ec',
    text: '#14151a',
    textMuted: '#6b6f7b',
    primary: '#4f46e5',
    primaryText: '#ffffff',
    accent: '#4f46e5',
    success: '#15803d',
    warning: '#a16207',
    danger: '#d92d3f',
    night: '#0f0d2b',
  },
  radius: {sm: 6, md: 8, lg: 12, xl: 16, '2xl': 20},
  fonts: {heading: SANS, body: SANS, mono: MONO},
};

/** Visitor-only accents. An owner can also choose a custom color. The standalone launcher mirrors these presets. */
export const CHAT_COLORS = {
  indigo: THEME.colors.primary,
  blue: '#1d4ed8',
  teal: '#0f766e',
  plum: '#7e22ce',
  ink: '#18181b',
};

/** What is written on a visitor accent: the first that is easy enough to read on it. */
export const CHAT_FOREGROUNDS = {light: '#ffffff', dark: '#000000'};
