import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {errorMessage, MAX_VERSION_NAME, MAX_VERSION_NOTE, updateVersion, type Version} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {FormSheet} from '@/ui/form-sheet';
import {Field, Input} from '@/ui/input';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';
import {validateVersion, formFromVersion} from './version-form';

/** The name and note are the only things about a version that can change. Its settings and knowledge are frozen. */
export function RenameVersionDialog({version, onClose, onSuccess}: {version: Version; onClose: () => void; onSuccess: () => void}) {
  const orgId = useOrgId();
  const [name, setName] = useState(version.name);
  const [note, setNote] = useState(version.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const errors = validateVersion({...formFromVersion(), name, note}, false);
  const changed = name.trim() !== version.name || note.trim() !== (version.note ?? '');
  const valid = Object.keys(errors).length === 0;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !valid || !changed) return;
    setBusy(true);
    setError('');
    try {
      await updateVersion(orgId, version.number, {
        ...(name.trim() !== version.name ? {name} : {}),
        ...(note.trim() !== (version.note ?? '') ? {note: note.trim() || null} : {}),
      });
      toast.success('Version updated');
      onSuccess();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught));
      setBusy(false);
    }
  }

  return (
    <FormSheet
      noValidate
      title="Rename version"
      description="Only the name and note change. The version keeps its settings and knowledge."
      action="Save"
      busy={busy}
      disabled={!valid || !changed}
      onClose={onClose}
      onSubmit={event => void submit(event)}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <Field label="Version name" error={errors.name} info="Names are unique within your organization.">
          {(props) => <Input {...props} autoFocus maxLength={MAX_VERSION_NAME} value={name} onChange={(event) => { setError(''); setName(event.target.value); }} />}
        </Field>
        <Field label="Note" optional error={errors.note}>
          {(props) => <Textarea {...props} rows={2} maxLength={MAX_VERSION_NOTE} value={note} onChange={(event) => { setError(''); setNote(event.target.value); }} />}
        </Field>
      </fieldset>
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </FormSheet>
  );
}
