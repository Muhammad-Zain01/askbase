// The pages of the app: one list for the sidebar, the title bar and the router, so they cannot drift apart.
import {BarChart3, FlaskConical, ListChecks, ListTodo, MessagesSquare, Settings, SlidersHorizontal, Upload, type LucideIcon} from 'lucide-react';

export type PagePath = '/ingestion' | '/chat' | '/evaluations/questions' | '/evaluations/reports' | '/evaluations/settings' | '/jobs' | '/settings';

export interface AppRoute {
  path: PagePath;
  /** The router pattern, when the page takes parameters in its address. Defaults to `path`. */
  pattern?: string;
  label: string;
  icon: LucideIcon;
  /** The sidebar heading the page sits under. */
  group: 'Workspace' | 'App';
  /** A heading the page is shown under, indented, with the other pages of that section. */
  section?: SectionName;
}

export type SectionName = 'Evaluations';

/** Sections group several pages under one heading in the sidebar. `home` is where the section's own link goes. */
export const SECTIONS: Record<SectionName, {icon: LucideIcon; home: PagePath}> = {
  Evaluations: {icon: FlaskConical, home: '/evaluations/questions'},
};

export const ROUTES: readonly AppRoute[] = [
  {path: '/ingestion', label: 'Ingestion', icon: Upload, group: 'Workspace'},
  {path: '/chat', pattern: '/chat/:sessionId?', label: 'Chat', icon: MessagesSquare, group: 'Workspace'},
  {path: '/evaluations/questions', label: 'Questions', icon: ListChecks, group: 'Workspace', section: 'Evaluations'},
  {path: '/evaluations/reports', pattern: '/evaluations/reports/:runId?', label: 'Reports', icon: BarChart3, group: 'Workspace', section: 'Evaluations'},
  {path: '/evaluations/settings', label: 'Settings', icon: SlidersHorizontal, group: 'Workspace', section: 'Evaluations'},
  {path: '/jobs', label: 'Jobs', icon: ListTodo, group: 'Workspace'},
  {path: '/settings', label: 'Settings', icon: Settings, group: 'App'},
];

export const HOME_PATH: PagePath = '/ingestion';

export type NavBlock = {kind: 'page'; route: AppRoute} | {kind: 'section'; name: SectionName; icon: LucideIcon; home: PagePath; routes: AppRoute[]};

/** What the sidebar shows under a heading, in order: single pages, and each section once, with its pages inside it. */
export function navigationBlocks(group: AppRoute['group']): NavBlock[] {
  const blocks: NavBlock[] = [];
  for (const route of ROUTES.filter((candidate) => candidate.group === group)) {
    if (!route.section) {
      blocks.push({kind: 'page', route});
      continue;
    }
    const existing = blocks.find((block): block is Extract<NavBlock, {kind: 'section'}> => block.kind === 'section' && block.name === route.section);
    if (existing) existing.routes.push(route);
    else blocks.push({kind: 'section', name: route.section, ...SECTIONS[route.section], routes: [route]});
  }
  return blocks;
}

export const GROUPS: AppRoute['group'][] = [...new Set(ROUTES.map((route) => route.group))];

/** The page an address belongs to: /chat/abc belongs to Chat, /evaluations/reports/abc to Reports. */
export function routeFor(pathname: string): AppRoute | undefined {
  return ROUTES.reduce<AppRoute | undefined>((closest, route) => {
    const matches = pathname === route.path || pathname.startsWith(`${route.path}/`);
    return matches && (!closest || route.path.length > closest.path.length) ? route : closest;
  }, undefined);
}

/** The breadcrumb for a page: its group, its section if it has one, then the page. */
export function breadcrumbFor(route: AppRoute): string[] {
  return [route.group, ...(route.section && route.section !== route.label ? [route.section] : []), route.label];
}
