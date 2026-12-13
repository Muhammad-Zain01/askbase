import {useState} from 'react';
import {BookOpen, Menu, PanelLeft} from 'lucide-react';
import {Link, Outlet, useLocation} from 'react-router';
import {AccountMenu} from '@/features/auth/account-menu';
import {cn} from '@/lib/cn';
import {Breadcrumb} from '@/ui/breadcrumb';
import {Button} from '@/ui/button';
import {buttonVariants} from '@/ui/button-variants';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {DOCS_PATH, routeFor} from '../routes';
import {BrandLockup} from './brand';
import {Navigation, Sidebar} from './sidebar';

function MobileNavigation() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Open navigation"><Menu aria-hidden /></Button>
      </SheetTrigger>
      <SheetContent title={<BrandLockup />} className="right-auto left-0 w-[min(16rem,88%)] border-r border-l-0" bodyClassName="px-2 py-3">
        <Navigation onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** The signed-in frame: the sidebar on the canvas, and the page in a bordered panel beside it. */
export function AppShell() {
  const [expanded, setExpanded] = useState(true);
  const current = routeFor(useLocation().pathname);
  return (
    <div className="flex h-full bg-background">
      {expanded && <Sidebar />}
      <div className={cn('flex min-w-0 flex-1 flex-col md:py-2 md:pr-2', !expanded && 'md:pl-2')}>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface md:rounded-lg md:border md:border-border md:shadow-xs">
          <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2 sm:px-3">
            <MobileNavigation />
            <Button variant="ghost" size="icon-sm" className="hidden md:inline-flex [&_svg]:size-4"
              aria-label={expanded ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={expanded} aria-controls={expanded ? 'sidebar' : undefined}
              onClick={() => setExpanded(!expanded)}>
              <PanelLeft aria-hidden />
            </Button>
            {current && <>
              <span aria-hidden className="hidden h-4 w-px bg-border sm:block" />
              <div className="hidden min-w-0 pl-1 sm:block">
                <Breadcrumb items={[{label: current.group}, {label: current.label}]} />
              </div>
              <span className="truncate text-sm font-medium sm:hidden">{current.label}</span>
            </>}
            <div className="ml-auto flex items-center gap-1">
              <Link to={DOCS_PATH} target="_blank" rel="noopener" aria-label="Documentation" className={buttonVariants({variant: 'ghost', size: 'sm'})}>
                <BookOpen aria-hidden /><span className="hidden lg:inline">Docs</span>
              </Link>
              <AccountMenu />
            </div>
          </header>
          <main className="min-h-0 flex-1">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
