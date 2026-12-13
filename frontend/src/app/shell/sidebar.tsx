import {Link} from 'react-router';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {OrganizationSwitcher} from '@/features/organizations/organization-switcher';
import {useJobs} from '@/features/jobs/jobs-context';
import {GROUPS, HOME_PATH, pagesFor} from '../routes';
import {BrandLockup} from './brand';
import {SidebarLink} from './nav-link';

export function Navigation({onNavigate}: {onNavigate?: () => void}) {
  const {activeCount} = useJobs();
  const isAdmin = useIsAdmin();
  return (
    <div className="space-y-7">
      <OrganizationSwitcher onNavigate={onNavigate} />
      <nav aria-label="Pages" className="space-y-6">
        {GROUPS.map((group) => (
          <div key={group}>
            <p className="mb-2 px-3 text-[11px] font-semibold tracking-[0.1em] text-muted uppercase">{group}</p>
            <div className="space-y-0.5">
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
    <aside id="sidebar" className="hidden w-60 shrink-0 flex-col border-r border-border bg-surface md:flex xl:w-66">
      <Link to={HOME_PATH} className="focus-ring flex h-17 shrink-0 items-center px-6">
        <BrandLockup />
      </Link>
      <div className="overflow-y-auto px-4 pt-3 pb-6">
        <Navigation />
      </div>
    </aside>
  );
}
