import {useProviderModels} from '@/features/settings/use-provider-models';
import {useState, type FormEvent} from 'react';
import {RotateCcw} from 'lucide-react';
import {errorMessage, MAX_INSTRUCTIONS, RETENTION_MAX, RETENTION_MIN, TOP_K_MAX, TOP_K_MIN, type Assistant, type AssistantChanges} from '@/lib/api';
import {formatDateTime} from '@/lib/format';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Textarea} from '@/ui/textarea';
import {toast} from '@/ui/toast';
import {DEFAULT_MODEL_VALUE, modelChoiceOptions} from '@/features/settings/chat-models';
import {assistantChanges, formFromAssistant, validateAssistant, type AssistantFormValues} from './assistant-form';

/**
 * How the assistant answers and where it may be embedded. Render it with `key={saved.updatedAt}` so it starts over
 * from the backend's values after each save.
 */
export function BehaviourForm({saved, onSave}: {saved: Assistant; onSave: (changes: AssistantChanges) => Promise<void>}) {
  const providerModels = useProviderModels();
  const [values, setValues] = useState<AssistantFormValues>(() => formFromAssistant(saved));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Partial<Record<keyof AssistantFormValues, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);

  const errors = validateAssistant(values);
  const valid = Object.keys(errors).length === 0;
  const changes = valid ? assistantChanges(saved, values) : {};
  const dirty = JSON.stringify(values) !== JSON.stringify(formFromAssistant(saved));
  const errorFor = (field: keyof AssistantFormValues) => (touched[field] || submitted ? errors[field] : undefined);

  const set = <K extends keyof AssistantFormValues>(field: K) => (value: AssistantFormValues[K]) => {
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
      toast.success('Assistant saved');
    } catch (caught) {
      setSaveError(errorMessage(caught));
      setSaving(false);
    }
  };

  const usingOrganizationModel = values.chatModel.trim() === '';
  const modelOptions = [{value: DEFAULT_MODEL_VALUE, label: 'Same as Settings', detail: 'the organization model'}, ...modelChoiceOptions(saved.chatModel ?? '', providerModels)];

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-6">
      <Card>
        <CardHeader title="Behavior" info="Instructions and the number of passages apply to the draft straight away, and to visitors from the next release you publish." />
        <CardContent className="space-y-4">
          <Field label="Instructions" optional error={errorFor('instructions')} hint="Tone, scope and anything the assistant should or should not do. It still answers only from your documents.">
            {(props) => <Textarea {...props} rows={5} maxLength={MAX_INSTRUCTIONS} value={values.instructions} onChange={(event) => set('instructions')(event.target.value)} placeholder="Answer in a friendly, concise way. Point people to support@example.com for anything you cannot answer." />}
          </Field>
          <Field label="Answer model" error={errorFor('chatModel')} hint={usingOrganizationModel ? `Using ${saved.effectiveChatModel}` : `Pinned to ${values.chatModel}`}>
            {(props) => (
              <div className="flex flex-col gap-2 sm:flex-row">
                <Select {...props} className="sm:min-w-0 sm:flex-1" value={usingOrganizationModel ? DEFAULT_MODEL_VALUE : values.chatModel} onValueChange={(choice) => set('chatModel')(choice === DEFAULT_MODEL_VALUE ? '' : choice)} options={modelOptions} />
                <Button variant="outline" onClick={() => set('chatModel')('')} disabled={usingOrganizationModel}>
                  <RotateCcw aria-hidden />
                  Use Settings model
                </Button>
              </div>
            )}
          </Field>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={values.showSources} onChange={(event) => set('showSources')(event.target.checked)} />
            Show sources in visitor chat
          </label>
          <Field label="Passages per answer" error={errorFor('topK')} hint={`${TOP_K_MIN} to ${TOP_K_MAX}`} info="How many passages are retrieved and given to the model for each question.">
            {(props) => <Input {...props} type="number" inputMode="numeric" min={TOP_K_MIN} max={TOP_K_MAX} value={values.topK} onChange={(event) => set('topK')(event.target.value)} className="max-w-40" />}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Allowed websites" info="The widget is a chat panel inside a frame. Browsers show it only on the websites listed here. The hosted link works everywhere." />
        <CardContent>
          <Field label="Websites" optional error={errorFor('allowedOrigins')} hint="One address per line, such as https://example.com or http://localhost:3000.">
            {(props) => <Textarea {...props} rows={3} value={values.allowedOrigins} onChange={(event) => set('allowedOrigins')(event.target.value)} placeholder="https://example.com" />}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Visitor history" info="Every question visitors ask, with the answer and the release that gave it, is kept so you can see what people want to know and turn questions into evaluation tests. Older entries are deleted." />
        <CardContent>
          <Field label="Keep history for" error={errorFor('historyRetentionDays')} hint={`${RETENTION_MIN} to ${RETENTION_MAX} days`}>
            {(props) => <Input {...props} type="number" inputMode="numeric" min={RETENTION_MIN} max={RETENTION_MAX} value={values.historyRetentionDays} onChange={(event) => set('historyRetentionDays')(event.target.value)} className="max-w-48" trailing="days" />}
          </Field>
        </CardContent>
      </Card>

      {saveError ? (
        <Alert tone="danger" title="The assistant was not saved">
          {saveError}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">{dirty ? 'You have unsaved changes.' : `Last saved ${formatDateTime(saved.updatedAt)}.`}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              setValues(formFromAssistant(saved));
              setTouched({});
              setSubmitted(false);
              setSaveError(null);
            }}
            disabled={!dirty || saving}
          >
            Discard changes
          </Button>
          <Button type="submit" loading={saving} disabled={!dirty}>
            Save assistant
          </Button>
        </div>
      </div>
    </form>
  );
}
