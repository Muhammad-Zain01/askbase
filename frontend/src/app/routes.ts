// The pages of the app: one list for the sidebar, the title bar and the router, so they cannot drift apart.
import {BarChart3, Bot, BookOpen, FlaskConical, ListChecks, ListTodo, MessagesSquare, MessageSquareQuote, Rocket, Settings, Building2, UserRound, SlidersHorizontal, Upload, Users, type LucideIcon} from 'lucide-react';

export type PagePath = '/ingestion' | '/chat' | '/releases' | '/assistant' | '/visitors' | '/settings/documentation' | '/account' | '/organizations/new' | '/team' | '/evaluations/questions' | '/evaluations/reports' | '/evaluations/settings' | '/jobs' | '/settings';

export interface AppRoute {
  path: PagePath;
  /** The router pattern, when the page takes parameters in its address. Defaults to `path`. */
  pattern?: string;
  label: string;
  icon: LucideIcon;
  /** The sidebar heading the page sits under. */
  group: 'Workspace' | 'App';
  /** Pages that change the organization are for admins and owners; everyone else does not see them. */
  admin?: true;
  hidden?: true;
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
  {path: '/releases', label: 'Releases', icon: Rocket, group: 'Workspace'},
  {path: '/assistant', label: 'Assistant', icon: Bot, group: 'Workspace', admin: true},
  {path: '/visitors', label: 'Visitors', icon: MessageSquareQuote, group: 'Workspace'},
  {path: '/evaluations/questions', label: 'Questions', icon: ListChecks, group: 'Workspace', section: 'Evaluations'},
  {path: '/evaluations/reports', pattern: '/evaluations/reports/:runId?', label: 'Reports', icon: BarChart3, group: 'Workspace', section: 'Evaluations'},
  {path: '/evaluations/settings', label: 'Settings', icon: SlidersHorizontal, group: 'Workspace', section: 'Evaluations', admin: true},
  {path: '/jobs', label: 'Jobs', icon: ListTodo, group: 'Workspace'},
  {path: '/team', label: 'Team', icon: Users, group: 'Workspace'},
  {path: '/settings', label: 'Settings', icon: Settings, group: 'App', admin: true},
  {path: '/settings/documentation', label: 'Documentation', icon: BookOpen, group: 'App', admin: true, hidden: true},
  {path: '/account', label: 'My account', icon: UserRound, group: 'App', hidden: true},
  {path: '/organizations/new', label: 'Create organization', icon: Building2, group: 'App', hidden: true},
];

export const HOME_PATH: PagePath = '/ingestion';

export type NavBlock = {kind: 'page'; route: AppRoute} | {kind: 'section'; name: SectionName; icon: LucideIcon; home: PagePath; routes: AppRoute[]};

/** What the sidebar shows under a heading, in order: single pages, and each section once, with its pages inside it. */
export function navigationBlocks(group: AppRoute['group'], isAdmin = true): NavBlock[] {
  const blocks: NavBlock[] = [];
  for (const route of ROUTES.filter((candidate) => candidate.group === group && !candidate.hidden && (isAdmin || !candidate.admin))) {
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

/** The groups that have at least one page this person may open. */
export const groupsFor = (isAdmin: boolean) => GROUPS.filter((group) => navigationBlocks(group, isAdmin).length > 0);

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
