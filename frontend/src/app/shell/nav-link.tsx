import {NavLink} from 'react-router';
import {useIngestion} from '@/features/ingestion/ingestion-context';
import {cn} from '@/lib/cn';
import {Tooltip} from '@/ui/tooltip';
import type {AppRoute} from '../routes';

/**
 * A page link in the navigation, with a count when it has work in progress. The current page is a tinted pill.
 * Collapsed, only the icon and count show and the name moves to a tooltip.
 */
export function SidebarLink({route, activeJobs = 0, collapsed = false, onNavigate}: {route: AppRoute; activeJobs?: number; collapsed?: boolean; onNavigate?: () => void}) {
  const {summary} = useIngestion();
  const count = route.path === '/knowledge' ? summary.pending : activeJobs;
  const progress = route.path === '/knowledge' ? `${count} uploading` : `${count} active`;
  const name = count > 0 ? `${route.label}, ${progress}` : route.label;
  const Icon = route.icon;
  // The tooltip joins class names as text, so the current page is styled through aria-current instead of a className function.
  const link = (
    <NavLink
      to={route.path}
      onClick={onNavigate}
      aria-label={collapsed ? name : undefined}
      className={cn('group relative flex h-9 shrink-0 items-center gap-3 rounded-full text-sm text-fg/75 outline-none transition-colors hover:bg-fg/5 hover:text-fg',
        'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary/55',
        'aria-[current=page]:bg-primary/12 aria-[current=page]:font-semibold aria-[current=page]:text-primary',
        collapsed ? 'mx-auto w-9 justify-center' : 'px-3')}
    >
      <Icon className="size-[18px] shrink-0 text-muted transition-colors group-hover:text-fg group-aria-[current=page]:stroke-[2.1] group-aria-[current=page]:text-primary" aria-hidden />
      {collapsed ? null : <span className="truncate">{route.label}</span>}
      {count > 0 ? (
        <span aria-label={progress}
          className={cn('inline-flex items-center justify-center rounded-full bg-primary text-2xs font-semibold tabular-nums text-primary-text',
            collapsed ? 'absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1' : 'ml-auto h-5 min-w-5 px-1.5')}>
          {count}
        </span>
      ) : null}
    </NavLink>
  );
  return collapsed ? <Tooltip label={name} side="right">{link}</Tooltip> : link;
}
