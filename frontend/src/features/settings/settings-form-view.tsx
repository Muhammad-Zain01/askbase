import {useState, type FormEvent} from 'react';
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

export function SettingsFormView({section, saved, options, onSave, saving, disabled}: {
  section: 'provider' | 'indexing';
  saving: boolean;
  disabled: boolean;
  saved: AppSettings;
  options: SetupOptions;
  onSave: (changes: SettingsChanges) => Promise<AppSettings>;
}) {
  // Overlay just this tab's edits on the latest saved values from both tabs.
  const [edits, setEdits] = useState<Partial<SettingsFormValues>>({});
  const values = {...formFromSettings(saved), ...edits};
  const [saveError, setSaveError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const changes = settingsChanges(saved, values);
  const dirty = Object.keys(changes).length > 0;
  const errors = validateSettings(values);
  if (section === 'provider' && !saved.configuredProviders.includes(values.provider) && !values.apiKey.trim()) {
    errors.apiKey = 'Enter an API key for the selected provider.';
  }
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
      await onSave(changes);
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
          description={<>{section === 'provider'
            ? 'Changing providers rebuilds the draft and affects chat, indexing and evaluations.'
            : 'Changing the embedding model or passage sizes rebuilds the draft.'} Follow progress in <Link to="/jobs" className="text-fg underline">Jobs</Link>.</>} />
        <fieldset disabled={saving} className="min-w-0">
          {section === 'provider' ? (
            <ProviderFields rows options={options} values={values} configured={saved.configuredProviders} allowDefault
              onChange={change} errors={visibleErrors} />
          ) : (
            <IndexingFields rows embeddingModels={options.embedding_models} values={values} onChange={change} errors={visibleErrors} />
          )}
        </fieldset>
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
