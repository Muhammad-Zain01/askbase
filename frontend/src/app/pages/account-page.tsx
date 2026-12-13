import {useState} from 'react';
import {changePassword, errorMessage, listSignIns, PASSWORD_MAX, PASSWORD_MIN, type SignIn} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {Field, Input} from '@/ui/input';
import {toast} from '@/ui/toast';
import {useAuth} from '@/features/auth/auth-context';

const OUTCOMES: Record<SignIn['outcome'], string> = {
  signed_in: 'Signed in',
  bad_password: 'Wrong password',
  unknown_email: 'Unknown email',
  too_many_attempts: 'Blocked: too many attempts',
};

function PasswordForm() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await changePassword({currentPassword: current, password: next});
      setCurrent('');
      setNext('');
      toast.success('Password changed. Other browsers were signed out.');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="grid gap-5 sm:grid-cols-2 [&>button]:justify-self-start [&>[role=alert]]:col-span-full" onSubmit={(event) => {event.preventDefault(); void submit();}}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label="Current password"><Input required type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} value={current} onChange={(event) => setCurrent(event.target.value)} /></Field>
      <Field label="New password" hint={`At least ${PASSWORD_MIN} characters.`}><Input required type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={next} onChange={(event) => setNext(event.target.value)} /></Field>
      <Button type="submit" loading={busy} disabled={!current || next.length < PASSWORD_MIN}>Change password</Button>
    </form>
  );
}

function RecentSignIns() {
  const activity = useResource('sign-ins', listSignIns);
  return (
    <section className="space-y-2">
      {activity.error ? <Alert tone="danger">{activity.error}</Alert> : null}
      {activity.data?.length === 0 ? <p className="text-sm text-muted">Nothing yet.</p> : null}
      <ul className="divide-y divide-border text-sm">
        {activity.data?.map((event) => (
          <li key={`${event.createdAt}-${event.outcome}`} className="flex items-baseline justify-between gap-3 py-3">
            <span className={event.success ? '' : 'text-danger'}>{OUTCOMES[event.outcome]}</span>
            <span className="text-xs text-muted">{event.address} · {formatDateTime(event.createdAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Who is signed in, a way to change the password, and the latest attempts to sign in to the account. */
export function AccountPage() {
  const {user} = useAuth();
  return (
    <ScrollPage>
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader title="My account" description="Check your sign-in details and manage your password." />
        <Card>
          <CardHeader title="Account information" />
          <CardContent>
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-muted">Name</dt><dd className="break-words font-medium">{user.name}</dd></div>
              <div><dt className="text-xs text-muted">Email</dt><dd className="break-words font-medium">{user.email}</dd></div>
            </dl>
          </CardContent>
        </Card>
        <Card><CardHeader title="Change password" /><CardContent><PasswordForm /></CardContent></Card>
        <Card><CardHeader title="Recent sign-ins" /><CardContent><RecentSignIns /></CardContent></Card>
      </div>
    </ScrollPage>
  );
}
