import {useState} from 'react';
import {errorMessage, PASSWORD_MAX} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';

export function CredentialsForm({submitLabel, onSubmit}: {submitLabel: string; onSubmit: (credentials: {email: string; password: string}) => Promise<void>}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit({email: email.trim(), password});
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4 [--control-h:44px]" onSubmit={(event) => {event.preventDefault(); void submit();}}>
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label="Email"><Input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></Field>
      <Field label="Password">
        <Input required type="password" autoComplete="current-password" maxLength={PASSWORD_MAX} value={password} onChange={(event) => setPassword(event.target.value)} />
      </Field>
      <Button type="submit" size="lg" className="mt-2 w-full" loading={busy} disabled={!email.trim() || !password}>{submitLabel}</Button>
    </form>
  );
}
