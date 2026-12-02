import {Link, Outlet, useLocation} from 'react-router';
import {cn} from '@/lib/cn';
import {Breadcrumb} from '@/ui/breadcrumb';
import {breadcrumbFor, GROUPS, navigationBlocks, routeFor} from '../routes';
import {BrandMark} from './brand';
import {Sidebar} from './sidebar';

/** On narrow windows the sidebar is hidden and the pages are reached from the title bar. A section is one link there. */
function CompactNav() {
  const current = routeFor(useLocation().pathname);
  const links = GROUPS.flatMap((group) =>
    navigationBlocks(group).map((block) =>
      block.kind === 'page'
        ? {key: block.route.path, to: block.route.path, label: block.route.label, active: current?.path === block.route.path}
        : {key: block.name, to: block.home, label: block.name, active: current?.section === block.name},
    ),
  );
  return (
    <nav aria-label="Pages" className="flex min-w-0 items-center gap-1 overflow-x-auto py-1 md:hidden">
      <BrandMark size={22} />
      {links.map((link) => (
        <Link
          key={link.key}
          to={link.to}
          aria-current={link.active ? 'page' : undefined}
          className={cn('focus-ring shrink-0 rounded-md px-2 py-1 text-sm font-medium', link.active ? 'bg-surface-alt text-fg' : 'text-muted hover:text-fg')}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * The frame around every page: the sidebar on the window's background, and the page in one raised panel beside it,
 * with a title bar showing where you are. Pages handle their own scrolling.
 */
export function AppShell() {
  const {pathname} = useLocation();
  const current = routeFor(pathname);

  return (
    <div className="flex h-full bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col p-2 md:pl-0">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-xs">
          <header className="flex h-12 shrink-0 items-center gap-4 border-b border-border px-4 sm:px-6">
            <div className="hidden md:block">{current ? <Breadcrumb items={breadcrumbFor(current).map((label) => ({label}))} /> : null}</div>
            <CompactNav />
          </header>
          <main className="min-h-0 flex-1">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
