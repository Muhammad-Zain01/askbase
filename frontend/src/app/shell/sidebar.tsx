import {Link} from 'react-router';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {OrganizationSwitcher} from '@/features/organizations/organization-switcher';
import {useJobs} from '@/features/jobs/jobs-context';
import {GROUPS, HOME_PATH, pagesFor} from '../routes';
import {BrandMark} from './brand';
import {SidebarLink} from './nav-link';
import {APP_NAME} from '../app-info';

export function Navigation({onNavigate}: {onNavigate?: () => void}) {
  const {activeCount} = useJobs();
  const isAdmin = useIsAdmin();
  return (
    <div className="space-y-3">
      <OrganizationSwitcher onNavigate={onNavigate} />
      <nav aria-label="Pages" className="space-y-3">
        {GROUPS.map((group) => (
          <div key={group}>
            <p className="px-2 pb-1 text-2xs font-medium text-muted">{group}</p>
            <div className="space-y-px">
              {pagesFor(group, isAdmin).map((route) => (
                <SidebarLink key={route.path} route={route} onNavigate={onNavigate} activeJobs={route.path === '/jobs' ? activeCount : 0} />
              ))}
            </div>
          </div>
        ))}
      </nav>
    </div>
  );
}

export function Sidebar() {
  return (
    <aside id="sidebar" className="hidden w-56 shrink-0 flex-col md:flex">
      <div className="mx-2 mt-2 flex h-11 shrink-0 items-center">
        <Link to={HOME_PATH} className="focus-ring flex h-8 items-center gap-2 rounded-md px-2 font-heading text-sm font-semibold tracking-[-0.02em] text-fg">
          <BrandMark size={20} />
          {APP_NAME}
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-1 pb-3">
        <Navigation />
      </div>
    </aside>
  );
}
