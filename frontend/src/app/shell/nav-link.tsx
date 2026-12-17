import {NavLink} from 'react-router';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {cn} from '@/lib/cn';
import type {AppRoute} from '../routes';

/** A page link in the navigation, with a count when it has work in progress. The current page is tinted with the primary colour. */
export function SidebarLink({route, activeJobs = 0, onNavigate}: {route: AppRoute; activeJobs?: number; onNavigate?: () => void}) {
  const {summary} = useIngestion();
  const count = route.path === '/knowledge' ? summary.pending : activeJobs;
  const Icon = route.icon;
  return (
    <NavLink
      to={route.path}
      onClick={onNavigate}
      className={({isActive}) =>
        cn('group focus-ring flex h-9 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors',
          isActive ? 'bg-primary/8 font-medium text-primary' : 'text-fg/75 hover:bg-fg/5 hover:text-fg')
      }
    >
      <Icon className="size-[18px] text-muted group-aria-[current=page]:text-primary" aria-hidden />
      <span className="truncate">{route.label}</span>
      {count > 0 ? (
        <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-2xs font-semibold tabular-nums text-primary-text" aria-label={route.path === '/knowledge' ? `${count} uploading` : `${count} active`}>
          {count}
        </span>
      ) : null}
    </NavLink>
  );
}
