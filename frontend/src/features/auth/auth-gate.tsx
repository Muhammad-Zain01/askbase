import {useMemo, type ReactNode} from 'react';
import {getAuthStatus, logIn, logOut, register} from '@/lib/api';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {AuthContext} from './auth-context';
import {AuthLayout} from './auth-layout';
import {SetupWizard} from '@/features/organizations/setup-wizard';
import {CredentialsForm} from './credentials-form';

function Screen({title, children}: {title: string; children: ReactNode}) {
  return (
    <section className="mx-auto w-full max-w-sm space-y-6">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {children}
    </section>
  );
}

/**
 * Shows the workspace only to a signed-in person. A new installation asks for its first account; after that, people
 * sign in to their workspace.
 */
export function AuthGate({children}: {children: ReactNode}) {
  const status = useResource('auth', getAuthStatus);
  const {reload} = status;
  const user = status.data?.user ?? null;
  const value = useMemo(
    () => (user ? {user, signOut: async () => { await logOut(); reload(); }} : null),
    [user, reload],
  );

  if (value) return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
  return (
    <AuthLayout>
      {status.error ? (
        <Screen title="Could not open AskBase">
          <Alert tone="danger">{status.error}</Alert>
          <Button variant="outline" onClick={reload}>Try again</Button>
        </Screen>
      ) : !status.data ? (
        <p role="status" className="text-sm text-muted">Opening workspace…</p>
      ) : status.data.setupRequired ? (
        <SetupWizard firstRun onComplete={async (organization, owner) => {
          await register({...owner, organization});
          reload();
        }} />
      ) : (
        <Screen title="Sign in to AskBase">
          <CredentialsForm submitLabel="Sign in" onSubmit={async ({email, password}) => { await logIn({email, password}); reload(); }} />
        </Screen>
      )}
    </AuthLayout>
  );
}
