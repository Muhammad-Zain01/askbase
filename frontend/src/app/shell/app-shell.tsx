import {useState} from 'react';
import {Menu, PanelLeft} from 'lucide-react';
import {Outlet} from 'react-router';
import {AccountMenu} from '@/features/auth/account-menu';
import {ReleaseProvider} from '@/features/release/release-provider';
import {Button} from '@/ui/button';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {BrandLockup} from './brand';
import {Navigation, Sidebar} from './sidebar';

function MobileNavigation() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="outline" size="icon" className="md:hidden" aria-label="Open navigation"><Menu aria-hidden /></Button>
      </SheetTrigger>
      <SheetContent title={<BrandLockup />} className="right-auto left-2 w-[min(16.5rem,88%)] bg-background" bodyClassName="flex flex-col overflow-hidden p-0">
        <Navigation onNavigate={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

/** The signed-in frame: the sidebar, the top bar and the page are three rounded panels floating on the desk. */
export function AppShell() {
  const [expanded, setExpanded] = useState(true);
  return (
    <ReleaseProvider>
      <div className="flex h-full gap-3 bg-desk p-2 md:p-3">
        <Sidebar collapsed={!expanded} />
        <div className="flex min-w-0 flex-1 flex-col gap-2 md:gap-3">
          <header className="flex h-14 shrink-0 items-center justify-between gap-3 rounded-2xl bg-background px-3.5 md:h-16 md:pr-5">
            <MobileNavigation />
            <Button variant="outline" size="icon" className="hidden md:inline-flex"
              aria-label={expanded ? 'Collapse sidebar' : 'Expand sidebar'} aria-expanded={expanded} aria-controls="sidebar"
              onClick={() => setExpanded(!expanded)}>
              <PanelLeft aria-hidden />
            </Button>
            <AccountMenu />
          </header>
          <main className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-background">
            <Outlet />
          </main>
        </div>
      </div>
    </ReleaseProvider>
  );
}
