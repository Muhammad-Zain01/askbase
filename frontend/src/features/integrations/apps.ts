// Official marks, unmodified apart from their size: https://www.firecrawl.dev/brand, https://www.context.dev,
// https://twenty.com and https://monid.ai/brand.
import type {Connector, Reach, ToolCatalog} from '@/lib/api/tools';
import contextdev from './logos/contextdev.png';
import firecrawl from './logos/firecrawl.png';
import monid from './logos/monid.svg';
import twenty from './logos/twenty.svg';

export interface App {
  id: string;
  name: string;
  category: string;
  /** What the assistant can do with it, in a few words. */
  description: string;
  logo: string;
  /** Connected with a key of its own, and brings its own tools. The other apps serve the shared web tools. */
  ownTools?: true;
  /** The app has one address, so connecting it takes the key alone. */
  keyOnly?: true;
}

/** The external applications an organization can connect, in the order they are shown. */
export const APPS: App[] = [
  {id: 'firecrawl', name: 'Firecrawl', category: 'Website crawling', description: 'Search, read and crawl websites', logo: firecrawl},
  {id: 'contextdev', name: 'Context.dev', category: 'Website crawling', description: 'Search, read websites and look up companies', logo: contextdev},
  {id: 'twenty', name: 'Twenty', category: 'CRM', description: 'People, companies, opportunities, tasks and notes', logo: twenty, ownTools: true},
  {id: 'monid', name: 'Monid', category: 'Data & research', description: 'Company, social and market data', logo: monid, ownTools: true, keyOnly: true},
];

/** Apps under their category, both in the order of `APPS`. */
export function byCategory(apps: App[] = APPS): [string, App[]][] {
  return [...new Set(apps.map(({category}) => category))].map((category) => [category, apps.filter((app) => app.category === category)]);
}

/** The connection of an app that brings its own tools. */
export const appConnector = (catalog: ToolCatalog, app: App): Connector | undefined =>
  app.ownTools && catalog.connectors.find(({kind}) => kind === app.id);

/** What to show beside an app's name, or nothing while it is not connected. */
export function appStatus(catalog: ToolCatalog, app: App): {label: string; tone: 'success' | 'warning'} | undefined {
  if (app.ownTools) return appConnector(catalog, app) && {label: 'Connected', tone: 'success'};
  const item = catalog.integrations.find(({id}) => id === app.id);
  if (!item?.connected) return undefined;
  return item.verified ? {label: 'Connected', tone: 'success'} : {label: 'Needs test', tone: 'warning'};
}

/** What disconnecting an app does. */
export const disconnectText = (app: App) =>
  `This removes the saved key. ${app.keyOnly ? 'Draft chat stops' : 'Draft chat and saved versions stop'} using its tools.`;

/** Which records a key can read, as a sentence. */
export function reachText(reach: Reach): string {
  const list = (can: boolean) => Object.keys(reach).filter((name) => reach[name] === can);
  const [yes, no] = [list(true), list(false)];
  const words = (names: string[], last: string) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${last} ${names.at(-1)}`;
  return `This key can read ${words(yes, 'and')}.${no.length ? ` It cannot read ${words(no, 'or')}.` : ''}`;
}
