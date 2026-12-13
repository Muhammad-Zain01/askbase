import {useState} from 'react';
import {errorMessage, MAX_ORGANIZATION_NAME} from '@/lib/api';
import {SettingsRow} from '@/features/settings/settings-row';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {CardFooter} from '@/ui/card';
import {Input} from '@/ui/input';

/** Edit the current organization’s name: one settings row and a footer with the save button. Render it inside a card. */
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
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {error ? <div className="border-b border-border p-(--pad)"><Alert tone="danger">{error}</Alert></div> : null}
      <SettingsRow label="Organization name" hint="Shown in the sidebar for everyone on your team.">
        {(props) => <Input {...props} required maxLength={MAX_ORGANIZATION_NAME} value={name} onChange={(event) => setName(event.target.value)} />}
      </SettingsRow>
      <CardFooter className="justify-end">
        <Button type="submit" variant={trimmed && trimmed !== initialName ? 'primary' : 'outline'} loading={busy} disabled={!trimmed || trimmed === initialName}>
          {submitLabel}
        </Button>
      </CardFooter>
    </form>
  );
}
