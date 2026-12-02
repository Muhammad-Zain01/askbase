import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {RotateCcw} from 'lucide-react';
import {errorMessage, type AppSettings, type SettingsChanges} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {toast} from '@/ui/toast';
import {chatModelOptions, DEFAULT_MODEL_VALUE} from './chat-models';
import {CHUNK_SIZE_MAX, CHUNK_SIZE_MIN, formFromSettings, settingsChanges, validateSettings, type SettingsFormValues} from './settings-form';

/**
 * The settings form. It starts from the saved settings; render it with `key={saved.updatedAt}` so it starts over from
 * the backend's values after each save.
 */
export function SettingsFormView({saved, onSave}: {saved: AppSettings; onSave: (changes: SettingsChanges) => Promise<AppSettings>}) {
  const [values, setValues] = useState<SettingsFormValues>(() => formFromSettings(saved));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Errors show once a field has been changed, or after trying to save, never on a form just opened.
  const [touched, setTouched] = useState<Partial<Record<keyof SettingsFormValues, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const errors = validateSettings(values);
  const valid = Object.keys(errors).length === 0;
  const changes = valid ? settingsChanges(saved, values) : {};
  const dirty = JSON.stringify(values) !== JSON.stringify(formFromSettings(saved));
  const errorFor = (field: keyof SettingsFormValues) => (touched[field] || submitted ? errors[field] : undefined);

  const set = (field: keyof SettingsFormValues) => (value: string) => {
    setValues((current) => ({...current, [field]: value}));
    setTouched((current) => ({...current, [field]: true}));
    setSaveError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!valid || !Object.keys(changes).length) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(changes);
      toast.success('Settings saved');
      // The parent remounts this form with the saved values.
    } catch (error) {
      setSaveError(errorMessage(error));
      setSaving(false);
    }
  };

  const discard = () => {
    setValues(formFromSettings(saved));
    setTouched({});
    setSubmitted(false);
    setSaveError(null);
  };

  const usingDefault = values.chatModel.trim() === '';
  const modelOptions = chatModelOptions(saved.defaultChatModel, saved.chatModel);

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-6">
      <Card>
        <CardHeader
          title="Answer model"
          description="The OpenRouter model that writes answers in Chat. Changes apply to the next question."
          actions={
            <Badge tone="primary" title="The model answers use right now">
              Now: {saved.effectiveChatModel}
            </Badge>
          }
        />
        <CardContent>
          <Field
            label="Chat model"
            error={errorFor('chatModel')}
            hint={usingDefault ? `Follows the backend's default model, ${saved.defaultChatModel}.` : `Pinned to ${values.chatModel}. All models are served through OpenRouter.`}
          >
            {(props) => (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select
                  {...props}
                  className="flex-1"
                  value={usingDefault ? DEFAULT_MODEL_VALUE : values.chatModel}
                  onValueChange={(choice) => set('chatModel')(choice === DEFAULT_MODEL_VALUE ? '' : choice)}
                  options={modelOptions}
                />
                <Button variant="outline" onClick={() => set('chatModel')('')} disabled={usingDefault}>
                  <RotateCcw aria-hidden />
                  Use default model
                </Button>
              </div>
            )}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Chunking" description="How documents are split into passages before they are embedded and stored." />
        <CardContent className="space-y-4">
          <Alert tone="info" title="Applies to future ingestion only">
            Documents already in the knowledge base keep their current passages. To split one with new settings, upload it again on the{' '}
            <Link to="/ingestion" className="font-medium text-primary underline-offset-4 hover:underline">
              Ingestion
            </Link>{' '}
            page.
          </Alert>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Chunk size" error={errorFor('chunkSize')} hint={`Characters per passage, ${CHUNK_SIZE_MIN} to ${CHUNK_SIZE_MAX}.`}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  inputMode="numeric"
                  min={CHUNK_SIZE_MIN}
                  max={CHUNK_SIZE_MAX}
                  step={50}
                  value={values.chunkSize}
                  onChange={(event) => set('chunkSize')(event.target.value)}
                  trailing="chars"
                />
              )}
            </Field>
            <Field label="Chunk overlap" error={errorFor('chunkOverlap')} hint="Characters shared by neighbouring passages; smaller than the size.">
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={CHUNK_SIZE_MAX - 1}
                  step={10}
                  value={values.chunkOverlap}
                  onChange={(event) => set('chunkOverlap')(event.target.value)}
                  trailing="chars"
                />
              )}
            </Field>
          </div>
        </CardContent>
      </Card>

      {saveError ? (
        <Alert tone="danger" title="Settings were not saved">
          {saveError}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">{dirty ? 'You have unsaved changes.' : `Last saved ${formatDateTime(saved.updatedAt)}.`}</p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={discard} disabled={!dirty || saving}>
            Discard changes
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty}>
            Save settings
          </Button>
        </div>
      </div>
    </form>
  );
}
