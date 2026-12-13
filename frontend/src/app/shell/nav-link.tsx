import {NavLink} from 'react-router';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {cn} from '@/lib/cn';
import type {AppRoute} from '../routes';

/** A page link in the navigation, with a count when it has work in progress. */
export function SidebarLink({route, activeJobs = 0, onNavigate}: {route: AppRoute; activeJobs?: number; onNavigate?: () => void}) {
  const {summary} = useIngestion();
  const count = route.path === '/ingestion' ? summary.pending : activeJobs;
  const Icon = route.icon;
  return (
    <NavLink
      to={route.path}
      onClick={onNavigate}
      className={({isActive}) =>
        cn('focus-ring flex h-10 shrink-0 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors', isActive ? 'bg-primary/10 font-semibold text-primary' : 'text-fg/75 hover:bg-surface-alt hover:text-fg')
      }
    >
      <Icon className="size-[18px]" aria-hidden />
      {route.label}
      {count > 0 ? (
        <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-2xs font-semibold tabular-nums text-primary-text" aria-label={route.path === '/ingestion' ? `${count} uploading` : `${count} active`}>
          {count}
        </span>
      ) : null}
    </NavLink>
  );
}
