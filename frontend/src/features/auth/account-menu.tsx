import {ChevronDown, LogOut, UserRound} from 'lucide-react';
import {Link} from 'react-router';
import {errorMessage} from '@/lib/api';
import {Avatar} from '@/ui/avatar';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {toast} from '@/ui/toast';
import {useAuth} from './auth-context';

export function AccountMenu() {
  const {user, signOut} = useAuth();
  return (
    <Menu>
      <MenuTrigger aria-label="Account menu" className="pressable focus-ring flex h-8 items-center gap-1.5 rounded-md px-1.5 hover:bg-fg/6 data-[state=open]:bg-fg/6">
        <Avatar name={user.name} size="sm" />
        <ChevronDown className="hidden size-3 text-muted sm:block" aria-hidden />
      </MenuTrigger>
      <MenuContent align="end" className="w-60">
        <MenuLabel className="py-1.5">
          <span className="block truncate text-sm font-medium text-fg">{user.name}</span>
          <span className="block truncate text-xs font-normal">{user.email}</span>
        </MenuLabel>
        <MenuSeparator />
        <MenuItem asChild>
          <Link to="/account"><UserRound aria-hidden />My account</Link>
        </MenuItem>
        <MenuItem onSelect={() => void signOut().catch((error: unknown) => toast.error(errorMessage(error)))}>
          <LogOut aria-hidden />Sign out
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
