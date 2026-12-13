import {useState} from 'react';
import {errorMessage, MAX_ORGANIZATION_NAME} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Field, Input} from '@/ui/input';

/** Edit the current organization’s name. */
export function OrganizationNameForm({initialName = '', submitLabel, onSubmit}: {initialName?: string; submitLabel: string; onSubmit: (name: string) => Promise<void>}) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      setBusy(false);
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-wrap items-end gap-4 [&>[role=alert]]:w-full"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field label="Organization name" className="min-w-48 flex-1">
        <Input required maxLength={MAX_ORGANIZATION_NAME} value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <Button type="submit" loading={busy} disabled={!trimmed || trimmed === initialName}>
        {submitLabel}
      </Button>
    </form>
  );
}
