import {useState} from 'react';
import {BookOpen, Menu, PanelLeft} from 'lucide-react';
import {Link, Outlet, useLocation} from 'react-router';
import {AccountMenu} from '@/features/auth/account-menu';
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
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open navigation"><Menu aria-hidden /></Button>
      </SheetTrigger>
      <SheetContent title={<BrandLockup />} className="right-auto left-0 w-[min(19rem,88%)] border-r border-l-0 sm:rounded-l-none sm:rounded-r-lg">
        <Navigation onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

export function AppShell() {
  const [expanded, setExpanded] = useState(true);
  const current = routeFor(useLocation().pathname);
  return (
    <div className="flex h-full bg-background">
      {expanded && <Sidebar />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-15 shrink-0 items-center gap-2 border-b border-border bg-surface px-3 sm:h-17 sm:gap-4 sm:px-6">
          <MobileNavigation />
          <Button variant="ghost" size="icon-sm" className="hidden md:inline-flex [&_svg]:size-4.5"
            aria-label={expanded ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={expanded} aria-controls={expanded ? 'sidebar' : undefined}
            onClick={() => setExpanded(!expanded)}>
            <PanelLeft aria-hidden />
          </Button>
          {current && <>
            <div className="hidden min-w-0 border-l border-border pl-5 sm:block">
              <Breadcrumb items={[{label: current.group}, {label: current.label}]} />
            </div>
            <span className="truncate font-medium sm:hidden">{current.label}</span>
          </>}
          <div className="ml-auto flex items-center gap-2 sm:gap-4">
            <Link to={DOCS_PATH} target="_blank" rel="noopener" aria-label="Documentation" className={buttonVariants({variant: 'ghost', size: 'sm'})}>
              <BookOpen aria-hidden /><span className="hidden lg:inline">Documentation</span>
            </Link>
            <AccountMenu />
          </div>
        </header>
        <main className="min-h-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
