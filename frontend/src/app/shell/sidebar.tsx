import {Link} from 'react-router';
import {AccountMenu} from '@/features/auth/account-menu';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {OrganizationSwitcher} from '@/features/organizations/organization-switcher';
import {UpdateNotice} from '@/features/release/update-notice';
import {useJobs} from '@/features/jobs/jobs-context';
import {GROUPS, HOME_PATH, pagesFor} from '../routes';
import {BrandMark} from './brand';
import {SidebarLink} from './nav-link';
import {APP_NAME} from '../app-info';

export function Navigation({onNavigate}: {onNavigate?: () => void}) {
  const {activeCount} = useJobs();
  const isAdmin = useIsAdmin();
  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pt-2 pb-3">
        <OrganizationSwitcher onNavigate={onNavigate} />
        <nav aria-label="Pages" className="space-y-4">
          {GROUPS.map((group) => (
            <div key={group}>
              <p className="px-2.5 pb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted">{group}</p>
              <div className="space-y-0.5">
                {pagesFor(group, isAdmin).map((route) => (
                  <SidebarLink key={route.path} route={route} onNavigate={onNavigate} activeJobs={route.path === '/jobs' ? activeCount : 0} />
                ))}
              </div>
            </div>
          ))}
        </nav>
      </div>
      <UpdateNotice onNavigate={onNavigate} />
      <div className="mx-3 shrink-0 border-t border-border py-2">
        <AccountMenu onNavigate={onNavigate} />
      </div>
    </>
  );
}

export function Sidebar() {
  return (
    <aside id="sidebar" className="hidden w-60 shrink-0 flex-col md:flex">
      <div className="mx-3 mt-2 flex h-12 shrink-0 items-center">
        <Link to={HOME_PATH} className="focus-ring flex h-9 items-center gap-2.5 rounded-md px-2 font-heading text-base font-semibold tracking-tight text-fg">
          <BrandMark size={24} />
          {APP_NAME}
        </Link>
      </div>
      <Navigation />
    </aside>
  );
}
