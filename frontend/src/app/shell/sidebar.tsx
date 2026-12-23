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

/** The organization, the pages and the account. `collapsed` keeps the icons only. */
export function Navigation({collapsed = false, onNavigate}: {collapsed?: boolean; onNavigate?: () => void}) {
  const {activeCount} = useJobs();
  const isAdmin = useIsAdmin();
  return (
    <>
      <div className={cn('min-h-0 flex-1 overflow-y-auto px-3 pt-2 pb-3', collapsed ? 'space-y-3 [scrollbar-width:none]' : 'space-y-4')}>
        <OrganizationSwitcher collapsed={collapsed} onNavigate={onNavigate} />
        <nav aria-label="Pages" className={collapsed ? 'space-y-2' : 'space-y-4'}>
          {GROUPS.map((group) => (
            <div key={group} className={cn(collapsed && 'relative border-border not-first:border-t not-first:pt-2')}>
              <p className={collapsed ? 'sr-only' : 'px-2.5 pb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted'}>{group}</p>
              <div className="space-y-0.5">
                {pagesFor(group, isAdmin).map((route) => (
                  <SidebarLink key={route.path} route={route} collapsed={collapsed} onNavigate={onNavigate} activeJobs={route.path === '/jobs' ? activeCount : 0} />
                ))}
              </div>
            </div>
          ))}
        </nav>
      </div>
      <UpdateNotice collapsed={collapsed} onNavigate={onNavigate} />
      <div className="mx-3 shrink-0 border-t border-border py-2">
        <AccountMenu collapsed={collapsed} onNavigate={onNavigate} />
      </div>
    </>
  );
}

export function Sidebar({collapsed}: {collapsed: boolean}) {
  return (
    <aside id="sidebar" className={cn('hidden shrink-0 flex-col md:flex', collapsed ? 'w-15' : 'w-60')}>
      <div className="mx-3 mt-2 flex h-12 shrink-0 items-center">
        <Link to={HOME_PATH} aria-label={collapsed ? APP_NAME : undefined}
          className={cn('focus-ring flex h-9 items-center gap-2.5 rounded-md font-heading text-base font-semibold tracking-tight text-fg', collapsed ? 'w-full justify-center' : 'px-2')}>
          <BrandMark size={24} />
          {collapsed ? null : APP_NAME}
        </Link>
      </div>
      <Navigation collapsed={collapsed} />
    </aside>
  );
}
