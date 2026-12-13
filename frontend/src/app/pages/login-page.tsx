import {useOutletContext} from 'react-router';
import {AuthLayout} from '@/features/auth/auth-layout';
import {CredentialsForm} from '@/features/auth/credentials-form';
import {logIn} from '@/lib/api';

export function LoginPage() {
  const reload = useOutletContext<() => void>();
  return (
    <AuthLayout>
      <h1 className="text-4xl font-semibold tracking-[-0.045em] sm:text-[40px]">Welcome back</h1>
      <p className="mt-3 mb-9 text-base text-muted">Sign in to your AskBase workspace.</p>
      <CredentialsForm onSubmit={async (credentials) => { await logIn(credentials); reload(); }} />
      <p className="mt-7 text-center text-sm text-muted">Need access? Contact your organization admin.</p>
    </AuthLayout>
  );
}
