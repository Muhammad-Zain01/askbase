import type {ReactNode} from 'react';
import {DOCS_PATH} from '@/app/routes';

export const groups = ['Getting started', 'Guides', 'Developer API'] as const;

export interface Guide {
  slug: string;
  group: typeof groups[number];
  label: string;
  title: string;
  summary: string;
  /** API reference pages set side-by-side examples, so their article is wider. */
  wide?: boolean;
  sections: {id: string; title: string; body: ReactNode}[];
}

export const guidePath = (slug: string) => slug ? `${DOCS_PATH}/${slug}` : DOCS_PATH;

// Every example uses this placeholder address. The public docs never read the address, session or organization
// of the visitor.
export const BASE_URL = 'https://askbase.example.com';
