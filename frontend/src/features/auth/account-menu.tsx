import {LogOut, UserRound} from 'lucide-react';
import {Link} from 'react-router';
import {errorMessage} from '@/lib/api';
import {Button} from '@/ui/button';
import {toast} from '@/ui/toast';
import {useAuth} from './auth-context';

/** The signed-in person at the foot of the navigation: their account, and a way to sign out. */
export function AccountMenu({onNavigate}: {onNavigate?: () => void}) {
  const {user, signOut} = useAuth();
  return (
    <div className="flex items-center gap-1 border-t border-border pt-3">
      <Link to="/account" onClick={onNavigate} className="focus-ring flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-fg/5">
        <UserRound className="size-4 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{user.name}</span>
          <span className="block truncate text-xs text-muted">{user.email}</span>
        </span>
      </Link>
      <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => void signOut().catch((error: unknown) => toast.error(errorMessage(error)))}>
        <LogOut aria-hidden />
      </Button>
    </div>
  );
}
