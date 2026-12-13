import type {LucideIcon} from 'lucide-react';
import type {ReactNode} from 'react';
import {DOCS_PATH} from '@/app/routes';

export const groups = ['Getting started', 'Guides', 'Developer API'] as const;

export interface Guide {
  slug: string;
  group: typeof groups[number];
  label: string;
  icon: LucideIcon;
  title: string;
  summary: string;
  sections: {id: string; title: string; body: ReactNode}[];
}

export const guidePath = (slug: string) => slug ? `${DOCS_PATH}/${slug}` : DOCS_PATH;

// Examples use the public server address only. No session, tenant ID or credentials are needed.
export const origin = typeof window === 'undefined' ? 'https://askbase.example.com' : window.location.origin;
