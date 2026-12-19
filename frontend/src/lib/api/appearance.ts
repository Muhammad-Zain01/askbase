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
  color: z.enum(['indigo', 'blue', 'teal', 'plum', 'ink']),
  icon: z.enum(['chat', 'support', 'help']),
  header: z.enum(['plain', 'solid', 'hidden']),
  links: z.array(z.object({label: z.string().trim().min(1).refine(label => Array.from(label).length <= 32), url: z.string().refine(validHeaderUrl)})).max(2),
});

export const WidgetAppearanceSchema = ChatAppearanceSchema.extend({
  side: z.enum(['left', 'right']),
  shape: z.enum(['rounded', 'circle']),
});

export type ChatAppearance = z.infer<typeof ChatAppearanceSchema>;
export type WidgetAppearance = z.infer<typeof WidgetAppearanceSchema>;
