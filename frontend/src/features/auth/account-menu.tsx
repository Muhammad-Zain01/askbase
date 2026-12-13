import * as Menu from '@radix-ui/react-dropdown-menu';
import {ChevronDown, LogOut, UserRound} from 'lucide-react';
import {Link} from 'react-router';
import {errorMessage} from '@/lib/api';
import {Avatar} from '@/ui/avatar';
import {toast} from '@/ui/toast';
import {useAuth} from './auth-context';

const item = 'flex cursor-pointer items-center gap-2.5 rounded-sm px-3 py-2.5 outline-none data-[highlighted]:bg-surface-alt';

export function AccountMenu() {
  const {user, signOut} = useAuth();
  return (
    <Menu.Root>
      <Menu.Trigger aria-label="Account menu" className="pressable focus-ring flex items-center gap-2 rounded-full hover:bg-surface-alt sm:pr-2">
        <Avatar name={user.name} />
        <ChevronDown className="hidden size-4 text-muted sm:block" aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={10} collisionPadding={8}
          className="animate-pop z-50 w-64 max-w-[95vw] rounded-lg border border-border bg-surface p-1.5 shadow-pop">
          <Menu.Label className="px-3 py-2">
            <span className="block truncate font-semibold">{user.name}</span>
            <span className="block truncate text-xs text-muted">{user.email}</span>
          </Menu.Label>
          <Menu.Separator className="my-1 h-px bg-border" />
          <Menu.Item asChild>
            <Link to="/account" className={item}><UserRound className="size-4" aria-hidden />My account</Link>
          </Menu.Item>
          <Menu.Item className={item} onSelect={() => void signOut().catch((error: unknown) => toast.error(errorMessage(error)))}>
            <LogOut className="size-4" aria-hidden />Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
