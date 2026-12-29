import {Link} from 'react-router';
import {AccountMenu} from '@/features/auth/account-menu';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {OrganizationSwitcher} from '@/features/organizations/organization-switcher';
import {UpdateNotice} from '@/features/release/update-notice';
import {useJobs} from '@/features/jobs/jobs-context';
import {cn} from '@/lib/cn';
import {GROUPS, HOME_PATH, pagesFor} from '../routes';
import {BrandMark} from './brand';
import {SidebarLink} from './nav-link';
import {APP_NAME} from '../app-info';

/** The organization, the pages, the update card and the account. `collapsed` keeps the icons only. */
export function Navigation({collapsed = false, onNavigate}: {collapsed?: boolean; onNavigate?: () => void}) {
  const {activeCount} = useJobs();
  const isAdmin = useIsAdmin();
  return (
    <>
      <div className="shrink-0 px-3.5"><OrganizationSwitcher collapsed={collapsed} onNavigate={onNavigate} /></div>
      <nav aria-label="Pages" className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3.5 pt-3.5 pb-2.5 [scrollbar-width:none]">
        {GROUPS.map((group) => (
          <div key={group} className="space-y-0.5">
            <p className={collapsed ? 'sr-only' : 'px-3 pb-1 text-2xs text-muted'}>{group}</p>
            {pagesFor(group, isAdmin).map((route) => (
              <SidebarLink key={route.path} route={route} collapsed={collapsed} onNavigate={onNavigate} activeJobs={route.path === '/jobs' ? activeCount : 0} />
            ))}
          </div>
        ))}
      </nav>
      <UpdateNotice collapsed={collapsed} onNavigate={onNavigate} />
      <div className="shrink-0 px-3.5 pb-3.5"><AccountMenu collapsed={collapsed} onNavigate={onNavigate} /></div>
    </>
  );
}

export function Sidebar({collapsed}: {collapsed: boolean}) {
  return (
    <aside id="sidebar" className={cn('hidden shrink-0 flex-col overflow-hidden rounded-2xl bg-background md:flex', collapsed ? 'w-17' : 'w-57')}>
      <div className="flex h-16 shrink-0 items-center px-3.5">
        <Link to={HOME_PATH} aria-label={collapsed ? APP_NAME : undefined}
          className={cn('focus-ring flex h-9 items-center gap-2.5 rounded-md font-heading text-lg font-semibold tracking-tight text-fg', collapsed ? 'w-full justify-center' : 'px-1.5')}>
          <BrandMark size={26} />
          {collapsed ? null : APP_NAME}
        </Link>
      </div>
      <Navigation collapsed={collapsed} />
    </aside>
  );
}
