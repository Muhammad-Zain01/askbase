// The pages of the app: one list for the sidebar, the title bar and the router, so they cannot drift apart.
import {LayoutDashboard, Wrench, BarChart3, Radio, ListChecks, ListTodo, MessagesSquare, MessageSquareQuote, Rocket, Settings, UserRound, SlidersHorizontal, Database, Users, type LucideIcon} from 'lucide-react';

export type PagePath = '/dashboard' | '/knowledge' | '/chat' | '/versions' | '/channels' | '/tools' | '/visitors' | '/account' | '/team' | '/evaluations/questions' | '/evaluations/reports' | '/evaluations/settings' | '/jobs' | '/settings';

export interface AppRoute {
  path: PagePath;
  /** The router pattern, when the page takes parameters in its address. Defaults to `path`. */
  pattern?: string;
  label: string;
  icon: LucideIcon;
  /** The sidebar heading the page sits under. */
  group: 'Workspace' | 'Evaluations' | 'Organization';
  /** Pages that change the organization are for admins and owners; everyone else does not see them. */
  admin?: true;
  hidden?: true;
}

export const ROUTES: readonly AppRoute[] = [
  {path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Workspace'},
  {path: '/knowledge', label: 'Knowledge', icon: Database, group: 'Workspace'},
  {path: '/chat', pattern: '/chat/:sessionId?', label: 'Chat', icon: MessagesSquare, group: 'Workspace'},
  {path: '/versions', label: 'Versions', icon: Rocket, group: 'Workspace'},
  {path: '/channels', label: 'Channels', icon: Radio, group: 'Workspace', admin: true},
  {path: '/tools', label: 'Tools', icon: Wrench, group: 'Workspace', admin: true},
  {path: '/visitors', label: 'Conversations', icon: MessageSquareQuote, group: 'Workspace'},
  {path: '/evaluations/questions', label: 'Questions', icon: ListChecks, group: 'Evaluations'},
  {path: '/evaluations/reports', pattern: '/evaluations/reports/:runId?', label: 'Reports', icon: BarChart3, group: 'Evaluations'},
  {path: '/evaluations/settings', label: 'Configuration', icon: SlidersHorizontal, group: 'Evaluations', admin: true},
  {path: '/jobs', label: 'Jobs', icon: ListTodo, group: 'Workspace'},
  {path: '/team', label: 'Team', icon: Users, group: 'Organization'},
  {path: '/settings', label: 'Settings', icon: Settings, group: 'Organization', admin: true},
  {path: '/account', label: 'My account', icon: UserRound, group: 'Organization', hidden: true},
];

export const LOGIN_PATH = '/login';
export const SETUP_PATH = '/setup';
export const CREATE_ORGANIZATION_PATH = '/organizations/new';

export const HOME_PATH: PagePath = '/dashboard';

export const GROUPS: AppRoute['group'][] = [...new Set(ROUTES.map((route) => route.group))];

export function pagesFor(group: AppRoute['group'], isAdmin: boolean) {
  return ROUTES.filter((route) => route.group === group && !route.hidden && (isAdmin || !route.admin));
}

/** The page an address belongs to: /chat/abc belongs to Chat, /evaluations/reports/abc to Reports. */
export function routeFor(pathname: string): AppRoute | undefined {
  return ROUTES.reduce<AppRoute | undefined>((closest, route) => {
    const matches = pathname === route.path || pathname.startsWith(`${route.path}/`);
    return matches && (!closest || route.path.length > closest.path.length) ? route : closest;
  }, undefined);
}

/** Keep the requested local address in browser history state, out of the sign-in URL. */
export function returnPath(state: unknown) {
  const from = state && typeof state === 'object' && 'from' in state ? state.from : null;
  return typeof from === 'string' && /^\/(?![/\\])/.test(from) ? from : HOME_PATH;
}
