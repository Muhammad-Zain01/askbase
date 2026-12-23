// Official marks, unmodified apart from their size: https://www.firecrawl.dev/brand and https://www.context.dev.
import contextdev from './logos/contextdev.png';
import firecrawl from './logos/firecrawl.png';

export interface App {
  id: string;
  name: string;
  category: string;
  /** What the assistant can do with it, in one line. */
  description: string;
  logo: string;
}

/** The external applications an organization can connect, in the order they are shown. */
export const APPS: App[] = [
  {id: 'firecrawl', name: 'Firecrawl', category: 'Website crawling', description: 'Search the web, read pages and crawl websites.', logo: firecrawl},
  {id: 'contextdev', name: 'Context.dev', category: 'Website crawling', description: 'Search the web and news, read websites and look up companies.', logo: contextdev},
];

/** Apps under their category, both in the order of `APPS`. */
export function byCategory(apps: App[] = APPS): [string, App[]][] {
  return [...new Set(apps.map(({category}) => category))].map((category) => [category, apps.filter((app) => app.category === category)]);
}
