import {AccountMenu} from '@/features/auth/account-menu';
import {useIsAdmin} from '@/features/organizations/organization-context';
import {OrganizationSwitcher} from '@/features/organizations/organization-switcher';
import {useJobs} from '@/features/jobs/jobs-context';
import {groupsFor, navigationBlocks} from '../routes';
import {BrandLockup} from './brand';
import {SidebarLink} from './nav-link';

const heading = 'px-3 pb-1.5 text-2xs font-semibold uppercase tracking-wider text-muted/80';

/** Every page, always visible, under short headings. Used by the sidebar and by the drawer on narrow windows. */
export function Navigation({onNavigate}: {onNavigate?: () => void}) {
  const {activeCount} = useJobs();
  const isAdmin = useIsAdmin();
  return (
    <nav aria-label="Pages" className="space-y-6">
      {groupsFor(isAdmin).map((group) => (
        <div key={group}>
          <p className={heading}>{group}</p>
          <div className="flex flex-col gap-0.5">
            {navigationBlocks(group, isAdmin).map((block) =>
              block.kind === 'page' ? (
                <SidebarLink key={block.route.path} route={block.route} onNavigate={onNavigate} activeJobs={block.route.path === '/jobs' ? activeCount : 0} />
              ) : (
                <div key={block.name} role="group" aria-label={block.name} className="py-4">
                  <p className={heading}>{block.name}</p>
                  <div className="flex flex-col gap-0.5">
                    {block.routes.map((route) => (
                      <SidebarLink key={route.path} route={route} onNavigate={onNavigate} />
                    ))}
                  </div>
                </div>
              ),
            )}
          </div>
        </div>
      ))}
    </nav>
  );
}

/** The page list on the left (wide windows only; narrow ones open it as a drawer). */
export function Sidebar() {
  return (
    <aside className="hidden w-60 shrink-0 flex-col overflow-y-auto border-r border-border bg-surface px-3 pb-4 pt-5 md:flex">
      <div className="mb-5 px-2">
        <BrandLockup />
      </div>
      <div className="mb-6">
        <OrganizationSwitcher />
      </div>
      <Navigation />
      <div className="mt-auto pt-6">
        <AccountMenu />
      </div>
    </aside>
  );
}
