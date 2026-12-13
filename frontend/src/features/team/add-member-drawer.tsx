import {UserPlus} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {addTeamMember, errorMessage, PASSWORD_MAX, PASSWORD_MIN} from '@/lib/api';
import {useOrgId} from '@/features/organizations/organization-context';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';
import {Sheet, SheetContent, SheetTrigger} from '@/ui/sheet';
import {toast} from '@/ui/toast';

const FORM_ID = 'add-team-member';

export function AddMemberDrawer({onAdded}: {onAdded: () => void}) {
  const orgId = useOrgId();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setEmail('');
      setPassword('');
      setError('');
    }
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await addTeamMember(orgId, email.trim(), password || undefined);
      toast.success('Team member added');
      onAdded();
      changeOpen(false);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!busy) changeOpen(next); }}>
      <SheetTrigger asChild><Button><UserPlus aria-hidden /> Add member</Button></SheetTrigger>
      <SheetContent title="Add team member" description="They can sign in with this email and the password you set." footer={
        <>
          <Button variant="outline" onClick={() => changeOpen(false)} disabled={busy}>Cancel</Button>
          <Button form={FORM_ID} type="submit" loading={busy} disabled={!email.trim()}>Add member</Button>
        </>
      }>
        <form id={FORM_ID} className="space-y-4" onSubmit={(event) => void submit(event)}>
          {error ? <Alert tone="danger">{error}</Alert> : null}
          <Field label="Email"><Input required type="email" autoComplete="off" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
          <Field label="Password" hint={`Use at least ${PASSWORD_MIN} characters for a new account. Leave blank for an existing account.`}>
            <Input type="password" autoComplete="new-password" minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX} value={password} onChange={(event) => setPassword(event.target.value)} />
          </Field>
        </form>
      </SheetContent>
    </Sheet>
  );
}
