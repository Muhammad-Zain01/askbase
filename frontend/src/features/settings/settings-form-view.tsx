import {useState, type FormEvent} from 'react';
import {useOrgId} from '@/features/organizations/organization-context';
import {Link} from 'react-router';
import {errorMessage, type AppSettings, type SettingsChanges} from '@/lib/api';
import type {SetupOptions} from '@/lib/api/setup';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {toast} from '@/ui/toast';
import {IndexingFields, ProviderFields} from './setup-fields';
import {affectsIndex, formFromSettings, settingsChanges, validateSettings, type SettingsFormValues} from './settings-form';

export function SettingsFormView({section, active, saved, options, onSave, saving, disabled}: {
  section: 'provider' | 'indexing';
  active: boolean;
  saving: boolean;
  disabled: boolean;
  saved: AppSettings;
  options: SetupOptions;
  onSave: (changes: SettingsChanges) => Promise<AppSettings>;
}) {
  const orgId = useOrgId();
  // Overlay just this tab's edits on the latest saved values from both tabs.
  const [edits, setEdits] = useState<Partial<SettingsFormValues>>({});
  const values = {...formFromSettings(saved), ...edits};
  const [saveError, setSaveError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const changes = settingsChanges(saved, values);
  const dirty = Object.keys(changes).length > 0;
  const errors = validateSettings(values);
  if (section === 'provider' && !saved.credentials.some((key) => key.provider === values.provider && key.slot === 'primary') && !values.apiKey.trim()) {
    errors.apiKey = 'Enter an API key for the selected provider.';
  }
  if (section === 'indexing' && values.embeddingSlot === 'embedding' && !values.embeddingApiKey.trim()
      && !saved.credentials.some((key) => key.provider === values.embeddingProvider && key.slot === 'embedding')) {
    errors.embeddingApiKey = 'Enter a separate embedding key.';
  }
  const previous = saved.previousIndex;
  const visibleErrors = submitted ? errors : undefined;

  const change = (patch: Partial<SettingsFormValues>) => {
    setEdits((current) => ({...current, ...patch}));
    setSaveError('');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dirty || saving || disabled) return;
    setSubmitted(true);
    if (Object.keys(errors).length) {
      const form = event.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setSaveError('');
    try {
      await onSave({...changes, expectedUpdatedAt: saved.updatedAt});
      setEdits({});
      setSubmitted(false);
      toast.success(affectsIndex(changes) ? 'Settings saved. Draft indexing has been scheduled.' : 'Settings saved.');
    } catch (error) {
      setSaveError(errorMessage(error));
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Card>
        <CardHeader title={section === 'provider' ? 'Model provider' : 'Indexing'}
          info={section === 'provider' ? 'Change the answer provider without rebuilding Draft. Evaluation defaults stay separate.' : undefined}
          description={section === 'indexing' && <>Changing the embedding provider, model or passage sizes rebuilds Draft. Live stays available. Follow progress in <Link to="/jobs" className="text-link">Jobs</Link>.</>} />
        <fieldset disabled={saving} className="min-w-0">
          {section === 'provider' ? (
            <ProviderFields rows options={options} values={values} credentials={saved.credentials} orgId={orgId} active={active} allowDefault
              onChange={change} errors={visibleErrors} />
          ) : (
            <IndexingFields rows options={options} credentials={saved.credentials} orgId={orgId} active={active} values={values} onChange={change} errors={visibleErrors} />
          )}
        </fieldset>
        {section === 'indexing' && previous && <div className="border-t border-border p-(--pad)">
          <Alert title="Draft is unavailable until indexing succeeds">
            Check <Link to="/jobs" className="text-link">Jobs</Link> to retry a failed rebuild or load the previous settings and save again.
            <Button className="mt-2" variant="outline" size="sm" type="button" onClick={() => change({
              embeddingProvider: previous.embedding_provider, embeddingModel: previous.embedding_model,
              embeddingSlot: previous.embedding_slot, embeddingApiKey: '',
              chunkSize: String(previous.chunk_size), chunkOverlap: String(previous.chunk_overlap),
            })}>Load previous index settings</Button>
          </Alert>
        </div>}
        {saveError ? <div className="border-t border-border p-(--pad)"><Alert tone="danger" title="Settings were not saved">{saveError}</Alert></div> : null}
        <CardFooter>
          <p className="mr-auto text-xs text-muted">{dirty ? 'You have unsaved changes.' : `Last saved ${formatDateTime(saved.updatedAt)}.`}</p>
          <Button variant="ghost" disabled={!dirty || saving} onClick={() => {
            setEdits({});
            setSubmitted(false);
            setSaveError('');
          }}>Discard changes</Button>
          <Button type="submit" variant={dirty ? 'primary' : 'outline'} loading={saving} disabled={!dirty || disabled}>Save settings</Button>
        </CardFooter>
      </Card>
    </form>
  );
}
