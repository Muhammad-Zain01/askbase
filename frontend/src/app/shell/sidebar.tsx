import {useId, useState} from 'react';
import {ChevronRight} from 'lucide-react';
import {useLocation} from 'react-router';
import {useJobs} from '@/features/jobs/jobs-context';
import {cn} from '@/lib/cn';
import {GROUPS, navigationBlocks, routeFor, type NavBlock} from '../routes';
import {BrandLockup} from './brand';
import {SidebarLink} from './nav-link';

/** A collapsible group of indented page links. */
function SidebarSection({block, active}: {block: Extract<NavBlock, {kind: 'section'}>; active: boolean}) {
  const [submenu, setSubmenu] = useState({active, open: active});
  const submenuId = useId();
  const Icon = block.icon;
  if (active !== submenu.active) setSubmenu({active, open: active || submenu.open});
  const {open} = submenu;

  return (
    <div role="group" aria-label={block.name}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={submenuId}
        onClick={() => setSubmenu({active, open: !open})}
        className={cn('focus-ring flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm font-medium hover:bg-fg/5 hover:text-fg', active ? 'text-fg' : 'text-muted')}
      >
        <Icon className="size-4" aria-hidden />
        {block.name}
        <ChevronRight className={cn('ml-auto size-3.5 text-muted motion-safe:transition-transform', open && 'rotate-90')} aria-hidden />
      </button>
      <div id={submenuId} hidden={!open}>
        <div className="ml-[18px] flex flex-col gap-px border-l border-border pl-2">
          {block.routes.map((route) => (
            <SidebarLink key={route.path} route={route} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The page list on the left (wide windows only; narrow ones get the links in the title bar). */
export function Sidebar() {
  const current = routeFor(useLocation().pathname);
  const {activeCount} = useJobs();
  return (
    <aside className="hidden w-60 shrink-0 flex-col px-3 pb-3 pt-4 md:flex">
      <div className="mb-6 px-2">
        <BrandLockup />
      </div>

      <nav aria-label="Pages" className="space-y-4">
        {GROUPS.map((group) => (
          <div key={group}>
            <p className="px-2.5 pb-1.5 text-2xs font-medium text-muted">{group}</p>
            <div className="flex flex-col gap-px">
              {navigationBlocks(group).map((block) =>
                block.kind === 'page' ? <SidebarLink key={block.route.path} route={block.route} activeJobs={block.route.path === '/jobs' ? activeCount : 0} /> : <SidebarSection key={block.name} block={block} active={current?.section === block.name} />,
              )}
            </div>
          </div>
        ))}
      </nav>
    </aside>
  );
}
