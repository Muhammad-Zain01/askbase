import {Link, useLocation} from 'react-router';
import {cn} from '@/lib/cn';
import {ROUTES, routeFor} from '@/app/routes';

/** The Evaluations pages as tabs, for narrow windows where the sidebar is hidden. */
export function SectionNav() {
  const current = routeFor(useLocation().pathname);
  return (
    <nav aria-label="Evaluations" className="flex gap-1 border-b border-border md:hidden">
      {ROUTES.filter((route) => route.section === 'Evaluations').map((route) => (
        <Link
          key={route.path}
          to={route.path}
          aria-current={current?.path === route.path ? 'page' : undefined}
          className={cn('focus-ring -mb-px rounded-t-md border-b-2 px-3 py-2 text-sm font-medium', current?.path === route.path ? 'border-primary text-fg' : 'border-transparent text-muted')}
        >
          {route.label}
        </Link>
      ))}
    </nav>
  );
}
