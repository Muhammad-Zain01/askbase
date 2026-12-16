import {NavLink} from 'react-router';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {cn} from '@/lib/cn';
import type {AppRoute} from '../routes';

/** A page link in the navigation, with a count when it has work in progress. The current page is a raised key. */
export function SidebarLink({route, activeJobs = 0, onNavigate}: {route: AppRoute; activeJobs?: number; onNavigate?: () => void}) {
  const {summary} = useIngestion();
  const count = route.path === '/knowledge' ? summary.pending : activeJobs;
  const Icon = route.icon;
  return (
    <NavLink
      to={route.path}
      onClick={onNavigate}
      className={({isActive}) =>
        cn('group focus-ring flex h-7 shrink-0 items-center gap-2 rounded-md px-2 text-sm transition-colors',
          isActive ? 'bevel-neutral font-medium text-fg' : 'border border-transparent text-fg/70 hover:bg-fg/5 hover:text-fg')
      }
    >
      <Icon className="size-4 text-muted group-aria-[current=page]:text-fg" aria-hidden />
      <span className="truncate">{route.label}</span>
      {count > 0 ? (
        <span className="ml-auto inline-flex h-4 min-w-4 items-center justify-center rounded-sm bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-text" aria-label={route.path === '/knowledge' ? `${count} uploading` : `${count} active`}>
          {count}
        </span>
      ) : null}
    </NavLink>
  );
}
