import {useEffect, useMemo} from 'react';
import {createPath, Navigate, Outlet, useLocation, useMatch} from 'react-router';
import {LOGIN_PATH, returnPath, SETUP_PATH} from '@/app/routes';
import {getAuthStatus, logOut} from '@/lib/api';
import {sessionEvents} from '@/lib/api/http';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {AuthContext} from './auth-context';
import {AuthLayout} from './auth-layout';

/** Shared by the guest pages and private workspace. Documentation and hosted assistants bypass this layout. */
export function AuthGate() {
  const location = useLocation();
  const login = useMatch(LOGIN_PATH);
  const setup = useMatch(SETUP_PATH);
  const {data, error, reload} = useResource('auth', getAuthStatus);
  const user = data?.user;
  const value = useMemo(
    () => (user ? {user, signOut: async () => { await logOut(); reload(); }} : null),
    [user, reload],
  );

  useEffect(() => {
    if (!user) return;
    sessionEvents.addEventListener('unauthorized', reload);
    return () => sessionEvents.removeEventListener('unauthorized', reload);
  }, [user, reload]);

  if (error) return (
    <AuthLayout>
      <div className="space-y-5">
        <h1 className="text-3xl font-semibold tracking-tight">Could not open AskBase</h1>
        <Alert tone="danger">{error}</Alert>
        <Button variant="outline" onClick={reload}>Try again</Button>
      </div>
    </AuthLayout>
  );
  if (!data) return <main role="status" className="grid h-full place-items-center text-muted">Opening workspace…</main>;

  if (value) {
    if (login || setup) return <Navigate replace to={returnPath(location.state)} />;
    return <AuthContext.Provider key={value.user.id} value={value}><Outlet /></AuthContext.Provider>;
  }

  if (data.setupRequired) {
    return setup ? <Outlet context={reload} /> : <Navigate replace to={SETUP_PATH} />;
  }
  if (login) return <Outlet context={reload} />;
  return <Navigate replace to={LOGIN_PATH} state={setup ? null : {from: createPath(location)}} />;
}
