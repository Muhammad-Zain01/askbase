import {ArrowUpCircle, ChevronsUpDown, LogOut, UserRound} from 'lucide-react';
import {Link} from 'react-router';
import {APP_NAME} from '@/app/app-info';
import {useRelease} from '@/features/release/release-context';
import {errorMessage} from '@/lib/api';
import {Avatar} from '@/ui/avatar';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {toast} from '@/ui/toast';
import {useAuth} from './auth-context';

/** The signed-in person at the right of the top bar. On a phone only the initials show. */
export function AccountMenu() {
  const {user, signOut} = useAuth();
  const {current, update, open} = useRelease();
  return (
    <Menu>
      <MenuTrigger aria-label="Account menu" className="pressable focus-ring flex min-w-0 items-center gap-2.5 rounded-full p-1 text-left hover:bg-fg/5 data-[state=open]:bg-primary/8 sm:pr-2.5">
        <Avatar name={user.name} className="size-9" />
        <span className="hidden max-w-48 truncate text-sm font-semibold sm:block">{user.name}</span>
        <ChevronsUpDown className="hidden size-4 shrink-0 text-muted sm:block" aria-hidden />
      </MenuTrigger>
      <MenuContent align="end" className="w-60">
        <MenuLabel className="truncate">{user.email}</MenuLabel>
        <MenuItem asChild>
          <Link to="/account"><UserRound aria-hidden />My account</Link>
        </MenuItem>
        <MenuItem onSelect={() => void signOut().catch((error: unknown) => toast.error(errorMessage(error)))}>
          <LogOut aria-hidden />Sign out
        </MenuItem>
        {current && <MenuSeparator />}
        {update && (
          <MenuItem className="font-medium text-primary [&_svg]:text-primary" onSelect={open}>
            <ArrowUpCircle aria-hidden />Update to v{update.version}
          </MenuItem>
        )}
        {current && <MenuLabel className="pb-1.5 font-normal tabular-nums">{APP_NAME} v{current}</MenuLabel>}
      </MenuContent>
    </Menu>
  );
}
