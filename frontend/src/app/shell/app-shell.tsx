import {useState} from 'react';
import {Menu} from 'lucide-react';
import {Outlet, useLocation} from 'react-router';
import {AccountMenu} from '@/features/auth/account-menu';
import {OrganizationSwitcher} from '@/features/organizations/organization-switcher';
import {Button} from '@/ui/button';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {routeFor} from '../routes';
import {Navigation, Sidebar} from './sidebar';

/** On narrow windows the sidebar is hidden: a title bar names the page and opens the same navigation as a drawer. */
function MobileBar() {
  const [open, setOpen] = useState(false);
  const current = routeFor(useLocation().pathname);
  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface px-3 md:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Open navigation">
            <Menu aria-hidden />
          </Button>
        </SheetTrigger>
        <SheetContent title="AskBase" className="left-0 right-auto w-[min(17rem,85%)] border-l-0 border-r sm:rounded-l-none sm:rounded-r-lg" bodyClassName="px-3">
          <div className="mb-6">
            <OrganizationSwitcher onNavigate={() => setOpen(false)} />
          </div>
          <Navigation onNavigate={() => setOpen(false)} />
          <div className="mt-6">
            <AccountMenu onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>
      <p className="truncate font-semibold">{current ? [current.section, current.label].filter(Boolean).join(' · ') : null}</p>
    </header>
  );
}

/** The frame around every page: the sidebar, and the page beside it. Pages handle their own scrolling. */
export function AppShell() {
  return (
    <div className="flex h-full bg-background">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileBar />
        <main className="min-h-0 flex-1">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
