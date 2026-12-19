import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {DEFAULT_MODEL_VALUE, modelChoiceOptions} from '@/features/settings/chat-models';
import {useProviderModels} from '@/features/settings/use-provider-models';
import {errorMessage, MAX_INSTRUCTIONS, RETENTION_MAX, RETENTION_MIN, TOP_K_MAX, TOP_K_MIN, updateAssistant, type Assistant, type Channel} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Checkbox} from '@/ui/checkbox';
import {Field, Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {SheetClose, SheetContent} from '@/ui/sheet';
import {Textarea} from '@/ui/textarea';
import {useOrgId} from '@/features/organizations/organization-context';
import {assistantChanges, formFromAssistant, validateAssistant, type AssistantFormValues} from './answer-form';
import {DraftSummary} from './draft-summary';

const FORM_ID = 'answer-settings';

/**
 * How the assistant answers, wherever it is offered: instructions, model, passages, citations and visitor history.
 * Saving updates Draft chat and the history setting at once; Publish copies the saved Draft into a new version.
 */
export function AnswerSettingsDrawer({saved, channels, onSaved, onPublished}: {
  saved: Assistant;
  channels?: Channel[];
  onSaved: (assistant: Assistant) => void;
  onPublished: () => void;
}) {
  const orgId = useOrgId();
  const [edits, setEdits] = useState<Partial<AssistantFormValues>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const values = {...formFromAssistant(saved), ...edits};
  const errors = validateAssistant(values);
  const valid = Object.keys(errors).length === 0;
  const changes = valid ? assistantChanges(saved, values) : {};
  const dirty = !valid || Object.keys(changes).length > 0;
  const shorterHistory = valid && Number(values.historyRetentionDays) < saved.historyRetentionDays;

  function change(patch: Partial<AssistantFormValues>) {
    setJustSaved(false);
    setEdits((current) => ({...current, ...patch}));
    setSaveError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !valid || !dirty) return;
    setSaving(true);
    setSaveError('');
    try {
      onSaved(await updateAssistant(orgId, changes));
      setEdits({});
      setJustSaved(true);
    } catch (caught) {
      setSaveError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SheetContent
      title="Answer settings"
      description="How the assistant answers in every channel. Saving updates Draft chat; publish a version to change what visitors get."
      footer={
        <>
          <span role="status" className="mr-auto text-xs text-muted">
            {dirty ? 'Unsaved changes' : justSaved ? 'Saved' : ''}
          </span>
          {dirty ? (
            <Button variant="ghost" disabled={saving} onClick={() => { setEdits({}); setSaveError(''); }}>
              Discard changes
            </Button>
          ) : (
            <SheetClose asChild>
              <Button variant="outline">Close</Button>
            </SheetClose>
          )}
          <Button type="submit" form={FORM_ID} variant={dirty ? 'primary' : 'outline'} loading={saving} disabled={!valid || !dirty}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <DraftSummary saved={saved} channels={channels} disabled={saving} onPublished={onPublished} />
        <form id={FORM_ID} onSubmit={(event) => void submit(event)} noValidate>
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <Field label="Instructions" optional error={errors.instructions} info="Describe the tone, scope and level of detail you want.">
              {(props) => (
                <Textarea
                  {...props}
                  rows={5}
                  maxLength={MAX_INSTRUCTIONS}
                  value={values.instructions}
                  onChange={(event) => change({instructions: event.target.value})}
                  placeholder="Keep answers short and friendly. If you can’t find an answer, suggest contacting support."
                />
              )}
            </Field>
            <AnswerModel
              defaultModel={saved.chatModel === null ? saved.effectiveChatModel : undefined}
              current={values.chatModel}
              error={errors.chatModel}
              onChange={(chatModel) => change({chatModel})}
            />
            <Field label="Passages per search" error={errors.topK} info={`Choose ${TOP_K_MIN}–${TOP_K_MAX} passages (top K). Try more if answers miss details. Fewer can reduce noise, cost and response time.`}>
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  inputMode="numeric"
                  min={TOP_K_MIN}
                  max={TOP_K_MAX}
                  value={values.topK}
                  onChange={(event) => change({topK: event.target.value})}
                  className="max-w-32"
                />
              )}
            </Field>
            <Field
              label="Sources"
              hint={
                <>
                  Show citations to visitors in every channel. Manage tool activity in{' '}
                  <Link to="/tools" className="text-link">
                    Tools
                  </Link>
                  .
                </>
              }
            >
              {(props) => (
                <label className="flex min-h-(--control-h) items-center gap-2 text-sm">
                  <Checkbox {...props} checked={values.showSources} onCheckedChange={(checked) => change({showSources: checked === true})} />
                  Show sources to visitors
                </label>
              )}
            </Field>
            <Field
              label="Keep visitor history for"
              error={errors.historyRetentionDays}
              hint={`Older questions and answers are deleted. Choose ${RETENTION_MIN}–${RETENTION_MAX} days.`}
            >
              {(props) => (
                <Input
                  {...props}
                  type="number"
                  inputMode="numeric"
                  min={RETENTION_MIN}
                  max={RETENTION_MAX}
                  value={values.historyRetentionDays}
                  onChange={(event) => change({historyRetentionDays: event.target.value})}
                  className="max-w-40"
                  trailing="days"
                />
              )}
            </Field>
            {shorterHistory && (
              <Alert tone="warning">
                Saving deletes visitor history older than {values.historyRetentionDays}{' '}
                {Number(values.historyRetentionDays) === 1 ? 'day' : 'days'} immediately.
              </Alert>
            )}
          </fieldset>
          {saveError && (
            <Alert tone="danger" title="Changes were not saved" className="mt-4">
              {saveError}
            </Alert>
          )}
        </form>
      </div>
    </SheetContent>
  );
}

function AnswerModel({current, defaultModel, error, onChange}: {current: string; defaultModel?: string; error?: string; onChange: (model: string) => void}) {
  const models = useProviderModels();
  const choices = modelChoiceOptions(current, models);
  const model = choices.find((item) => item.value === defaultModel)?.label ?? defaultModel;
  const options = [{value: DEFAULT_MODEL_VALUE, label: model ? `Organization default · ${model}` : 'Organization default'}, ...choices];
  return (
    <Field
      label="Answer model"
      error={error}
      hint={
        <>
          Use the model from{' '}
          <Link to="/settings#provider" className="text-link">
            Settings
          </Link>{' '}
          or choose one for this assistant.
        </>
      }
    >
      {(props) => (
        <Select
          {...props}
          value={current || DEFAULT_MODEL_VALUE}
          onValueChange={(choice) => onChange(choice === DEFAULT_MODEL_VALUE ? '' : choice)}
          options={options}
        />
      )}
    </Field>
  );
}
