import {useOutletContext} from 'react-router';
import {AuthLayout} from '@/features/auth/auth-layout';
import {CredentialsForm} from '@/features/auth/credentials-form';
import {logIn} from '@/lib/api';

export function LoginPage() {
  const reload = useOutletContext<() => void>();
  return (
    <AuthLayout title="Sign in to AskBase" description="Need access? Ask your organization admin.">
      <CredentialsForm onSubmit={async (credentials) => { await logIn(credentials); reload(); }} />
    </AuthLayout>
  );
}
