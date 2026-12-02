import {NavLink} from 'react-router';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {cn} from '@/lib/cn';
import type {AppRoute} from '../routes';

/** A page link in the sidebar, with a count when it has work in progress. */
export function SidebarLink({route, activeJobs = 0}: {route: AppRoute; activeJobs?: number}) {
  const {summary} = useIngestion();
  const count = route.path === '/ingestion' ? summary.pending : activeJobs;
  const Icon = route.icon;
  return (
    <NavLink
      to={route.path}
      className={({isActive}) =>
        cn(
          'focus-ring flex h-8 items-center gap-2.5 rounded-md border px-2.5 text-sm font-medium transition-colors',
          isActive ? 'border-border bg-surface text-fg shadow-xs' : 'border-transparent text-muted hover:bg-fg/5 hover:text-fg',
        )
      }
    >
      <Icon className="size-4" aria-hidden />
      {route.label}
      {count > 0 ? (
        <span className="ml-auto inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-2xs font-semibold tabular-nums text-primary-text" aria-label={route.path === '/ingestion' ? `${count} uploading` : `${count} active`}>
          {count}
        </span>
      ) : null}
    </NavLink>
  );
}
