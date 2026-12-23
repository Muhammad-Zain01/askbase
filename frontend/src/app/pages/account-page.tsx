import {useState} from 'react';
import {changePassword, errorMessage, listSignIns, PASSWORD_MAX, PASSWORD_MIN, type SignIn} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {useResource} from '@/lib/use-resource';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Badge} from '@/ui/badge';
import {Skeleton} from '@/ui/skeleton';
import {Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow} from '@/ui/table';
import {SettingsRow} from '@/features/settings/settings-row';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {PageHeader} from '../shell/page-header';
import {ScrollPage} from '../shell/scroll-page';
import {Input} from '@/ui/input';
import {toast} from '@/ui/toast';
import {useAuth} from '@/features/auth/auth-context';

type Section = 'profile' | 'password' | 'sign-ins';
const sections = [
  {value: 'profile', label: 'Profile'},
  {value: 'password', label: 'Password'},
  {value: 'sign-ins', label: 'Recent sign-ins'},
] satisfies {value: Section; label: string}[];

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
    <form className="divide-y divide-border" onSubmit={(event) => {event.preventDefault(); void submit();}}>
      {error ? <div className="p-(--pad)"><Alert tone="danger">{error}</Alert></div> : null}
      <SettingsRow label="Current password">
        {(props) => <Input {...props} required type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} value={current} onChange={(event) => setCurrent(event.target.value)} />}
      </SettingsRow>
      <SettingsRow label="New password" hint={`At least ${PASSWORD_MIN} characters.`}>
        {(props) => <Input {...props} required type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={next} onChange={(event) => setNext(event.target.value)} />}
      </SettingsRow>
      <CardFooter className="justify-end">
        <Button type="submit" loading={busy} disabled={!current || next.length < PASSWORD_MIN}>Change password</Button>
      </CardFooter>
    </form>
  );
}

function RecentSignIns() {
  const activity = useResource('sign-ins', listSignIns);
  return (
    <Card>
      <CardHeader title="Recent sign-ins" info="The latest attempts to sign in to your account." />
      {activity.error ? <div className="p-(--pad)"><Alert tone="danger">{activity.error}</Alert></div> : null}
      {!activity.data && !activity.error ? <Skeleton role="status" aria-label="Loading sign-ins" className="m-(--pad) h-20" /> : null}
      {activity.data?.length === 0 ? <p className="p-(--pad) text-sm text-muted">Nothing yet.</p> : null}
      {activity.data?.length ? (
        <Table stack>
          <TableHead>
            <tr>
              <TableHeaderCell>Outcome</TableHeaderCell>
              <TableHeaderCell>Address</TableHeaderCell>
              <TableHeaderCell className="text-right">When</TableHeaderCell>
            </tr>
          </TableHead>
          <TableBody>
            {activity.data.map((event) => (
              <TableRow key={`${event.createdAt}-${event.outcome}`}>
                <TableCell><Badge dot tone={event.success ? 'success' : 'danger'}>{OUTCOMES[event.outcome]}</Badge></TableCell>
                <TableCell className="font-mono text-xs text-muted">{event.address}</TableCell>
                <TableCell className="whitespace-nowrap text-right text-muted">{formatDateTime(event.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
    </Card>
  );
}

function Profile() {
  const {user} = useAuth();
  return (
    <Card>
      <CardHeader title="Profile" />
      <dl className="divide-y divide-border">
        {[['Name', user.name], ['Email', user.email]].map(([label, value]) => (
          <div key={label} className="grid gap-x-8 gap-y-1 px-(--pad) py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <dt className="text-sm font-medium">{label}</dt>
            <dd className="min-w-0 break-words text-sm">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

/** Who is signed in, a way to change the password, and the latest attempts to sign in to the account. */
export function AccountPage() {
  return (
    <ScrollPage>
      <PageHeader title="My account" info="Check your sign-in details and manage your password." />
      <SettingsTabs id="account" label="My account" items={sections}>
        {(section) => (
          <>
            {section === 'profile' && <Profile />}
            {/* Keep a half-typed password and any error when switching tabs. */}
            <div hidden={section !== 'password'}>
              <Card><CardHeader title="Change password" description="Other browsers are signed out when you change it." /><PasswordForm /></Card>
            </div>
            {section === 'sign-ins' && <RecentSignIns />}
          </>
        )}
      </SettingsTabs>
    </ScrollPage>
  );
}
