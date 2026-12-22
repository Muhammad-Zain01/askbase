import {z} from 'zod';

/** Header links are public and opened by visitors. Never accept markup or arbitrary URL schemes. */
export function validHeaderUrl(value: string) {
  if (Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) return false;
  if (!/^https:\/\/[^/?#@]+(?:[/?#]|$)/i.test(value) || /[\s\\]/.test(value) || Array.from(value).length > 1024) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const ChatAppearanceSchema = z.object({
  /** A preset, or a custom color. The server and the launcher accept the same form only. */
  color: z.union([z.enum(['indigo', 'blue', 'teal', 'plum', 'ink']), z.string().regex(/^#[0-9a-f]{6}$/).transform(value => value as `#${string}`)]),
  icon: z.enum(['chat', 'support', 'help']),
  header: z.enum(['plain', 'solid', 'hidden']),
  links: z.array(z.object({label: z.string().trim().min(1).refine(label => Array.from(label).length <= 32), url: z.string().refine(validHeaderUrl)})).max(2),
});

export const WIDGET_SIZES = {
  spacing: {max: 64, default: 16},
  button_radius: {max: 20, default: 6},
  panel_radius: {max: 32, default: 6},
} as const;

export const WidgetAppearanceSchema = ChatAppearanceSchema.extend({
  side: z.enum(['left', 'right']),
  shape: z.enum(['rounded', 'circle']),
  // Pixels, limited by backend/app/schemas/channels.py. A widget saved before these existed has the defaults.
  spacing: z.number().int().min(0).max(WIDGET_SIZES.spacing.max).default(WIDGET_SIZES.spacing.default),
  button_radius: z.number().int().min(0).max(WIDGET_SIZES.button_radius.max).default(WIDGET_SIZES.button_radius.default),
  panel_radius: z.number().int().min(0).max(WIDGET_SIZES.panel_radius.max).default(WIDGET_SIZES.panel_radius.default),
});

export type ChatAppearance = z.infer<typeof ChatAppearanceSchema>;
export type WidgetAppearance = z.infer<typeof WidgetAppearanceSchema>;
