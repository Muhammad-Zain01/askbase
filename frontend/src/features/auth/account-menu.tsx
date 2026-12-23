import {ArrowUpCircle, ChevronsUpDown, LogOut, UserRound} from 'lucide-react';
import {Link} from 'react-router';
import {APP_NAME} from '@/app/app-info';
import {useRelease} from '@/features/release/release-context';
import {errorMessage} from '@/lib/api';
import {cn} from '@/lib/cn';
import {Avatar} from '@/ui/avatar';
import {Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger} from '@/ui/menu';
import {toast} from '@/ui/toast';
import {useAuth} from './auth-context';

export function AccountMenu({collapsed = false, onNavigate}: {collapsed?: boolean; onNavigate?: () => void}) {
  const {user, signOut} = useAuth();
  const {current, update, open} = useRelease();
  return (
    <Menu>
      <MenuTrigger aria-label="Account menu" className={cn('pressable focus-ring flex w-full items-center gap-2.5 rounded-md py-2 text-left hover:bg-fg/6 data-[state=open]:bg-primary/8', collapsed ? 'justify-center' : 'px-2')}>
        <Avatar name={user.name} />
        {collapsed ? null : <>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-fg">{user.name}</span>
            <span className="block truncate text-xs font-normal">{user.email}</span>
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted" aria-hidden />
        </>}
      </MenuTrigger>
      <MenuContent side={collapsed ? 'right' : 'top'} align={collapsed ? 'end' : 'start'} className={collapsed ? 'w-56' : 'w-(--radix-dropdown-menu-trigger-width)'}>
        {collapsed && <MenuLabel className="truncate">{user.email}</MenuLabel>}
        <MenuItem asChild>
          <Link to="/account" onClick={onNavigate}><UserRound aria-hidden />My account</Link>
        </MenuItem>
        <MenuItem onSelect={() => void signOut().catch((error: unknown) => toast.error(errorMessage(error)))}>
          <LogOut aria-hidden />Sign out
        </MenuItem>
        {current && <MenuSeparator />}
        {update && (
          <MenuItem className="font-medium text-primary [&_svg]:text-primary" onSelect={() => { onNavigate?.(); open(); }}>
            <ArrowUpCircle aria-hidden />Update to v{update.version}
          </MenuItem>
        )}
        {current && <MenuLabel className="pb-1.5 font-normal tabular-nums">{APP_NAME} v{current}</MenuLabel>}
      </MenuContent>
    </Menu>
  );
}
