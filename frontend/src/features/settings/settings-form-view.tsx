import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {errorMessage, type AppSettings, type SettingsChanges} from '@/lib/api';
import type {SetupOptions} from '@/lib/api/setup';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {toast} from '@/ui/toast';
import {IndexingFields, ProviderFields} from './setup-fields';
import {affectsIndex, formFromSettings, settingsChanges, validateSettings, type SettingsFormValues} from './settings-form';

export function SettingsFormView({saved, options, onSave}: {
  saved: AppSettings;
  options: SetupOptions;
  onSave: (changes: SettingsChanges) => Promise<AppSettings>;
}) {
  const [values, setValues] = useState(() => formFromSettings(saved));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const changes = settingsChanges(saved, values);
  const dirty = Object.keys(changes).length > 0;
  const errors = validateSettings(values);
  if (!saved.configuredProviders.includes(values.provider) && !values.apiKey.trim()) {
    errors.apiKey = 'Enter an API key for the selected provider.';
  }
  const visibleErrors = submitted ? errors : undefined;

  const change = (patch: Partial<SettingsFormValues>) => {
    setValues((current) => ({...current, ...patch}));
    setSaveError('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!dirty || saving || Object.keys(errors).length) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSave(changes);
      toast.success(affectsIndex(changes) ? 'Settings saved. Draft indexing has been scheduled.' : 'Settings saved.');
    } catch (error) {
      setSaveError(errorMessage(error));
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-6">
      <Card>
        <CardHeader title="Model provider" description="Choose the provider for chat, indexing, and evaluations." />
        <CardContent>
          <ProviderFields options={options} values={values} configured={saved.configuredProviders} allowDefault
            onChange={change} errors={visibleErrors} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Indexing" />
        <CardContent className="space-y-4">
          <IndexingFields embeddingModels={options.embedding_models} values={values} onChange={change} errors={visibleErrors} />
          <p className="text-xs text-muted">
            Changing the provider or indexing settings rebuilds the draft. Follow progress in{' '}
            <Link to="/jobs" className="font-medium text-primary underline-offset-4 hover:underline">Jobs</Link>.
          </p>
        </CardContent>
      </Card>
      {saveError ? <Alert tone="danger" title="Settings were not saved">{saveError}</Alert> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">{dirty ? 'You have unsaved changes.' : `Last saved ${formatDateTime(saved.updatedAt)}.`}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={!dirty || saving} onClick={() => {
            setValues(formFromSettings(saved));
            setSubmitted(false);
            setSaveError('');
          }}>Discard changes</Button>
          <Button type="submit" loading={saving} disabled={!dirty}>Save settings</Button>
        </div>
      </div>
    </form>
  );
}
