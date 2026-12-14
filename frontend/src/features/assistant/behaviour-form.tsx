import {useState, type FormEvent} from 'react';
import {Link} from 'react-router';
import {WebsiteInputs} from '@/features/settings/allowed-websites';
import {DEFAULT_MODEL_VALUE, modelChoiceOptions} from '@/features/settings/chat-models';
import {SettingsRow} from '@/features/settings/settings-row';
import {useProviderModels} from '@/features/settings/use-provider-models';
import {errorMessage, MAX_INSTRUCTIONS, MAX_ORIGINS, RETENTION_MAX, RETENTION_MIN, TOP_K_MAX, TOP_K_MIN, type Assistant, type AssistantChanges} from '@/lib/api';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {Textarea} from '@/ui/textarea';
import {assistantChanges, formFromAssistant, normalizeOrigin, validateAssistant, type AssistantFormValues} from './assistant-form';
import {CopyField} from './copy-field';
import {widgetSnippet} from './embed';

export type FormSection = 'answers' | 'visitors' | 'widget';

const headings = {
  answers: {
    title: 'How the assistant answers',
    description: (
      <>
        Try changes in draft chat. Visitors see them after you{' '}
        <Link to="/releases" className="text-fg underline">
          publish a release
        </Link>
        .
      </>
    ),
  },
  visitors: {
    title: 'Visitor settings',
    description: 'These changes take effect as soon as you save.',
  },
  widget: {
    title: 'Website widget',
    description: 'Choose where to embed the chat window. The hosted link works on its own.',
  },
};

interface FormProps {
  section: FormSection;
  orgId: string;
  saved: Assistant;
  saving: boolean;
  disabled: boolean;
  onSave: (changes: AssistantChanges) => Promise<void>;
}

export function BehaviourForm({section, orgId, saved, saving, disabled, onSave}: FormProps) {
  const [edits, setEdits] = useState<Partial<AssistantFormValues>>({});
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
    if (disabled || !valid || !dirty) return;
    setSaveError('');
    try {
      await onSave(changes);
      setEdits({});
      setJustSaved(true);
    } catch (caught) {
      setSaveError(errorMessage(caught));
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <Card>
        <CardHeader {...headings[section]} />
        <fieldset disabled={saving} className="min-w-0 divide-y divide-border">
          {section === 'answers' && (
            <>
              <SettingsRow label="Instructions" optional error={errors.instructions} hint="Describe the tone, scope and level of detail you want.">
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
              </SettingsRow>
              <AnswerModel
                defaultModel={saved.chatModel === null ? saved.effectiveChatModel : undefined}
                current={values.chatModel}
                error={errors.chatModel}
                onChange={(chatModel) => change({chatModel})}
              />
              <SettingsRow
                label="Passages per search"
                error={errors.topK}
                hint={`How many passages each search can return. Choose ${TOP_K_MIN}–${TOP_K_MAX}.`}
              >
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
              </SettingsRow>
            </>
          )}
          {section === 'visitors' && (
            <>
              <SettingsRow
                label="Sources"
                hint={
                  <>
                    Show citations in public chat and API responses. Manage tool activity in{' '}
                    <Link to="/tools" className="text-fg underline">
                      Tools
                    </Link>
                    .
                  </>
                }
              >
                {(props) => (
                  <label className="flex min-h-(--control-h) items-center gap-2 text-sm">
                    <input
                      {...props}
                      type="checkbox"
                      className="size-3.5 accent-primary"
                      checked={values.showSources}
                      onChange={(event) => change({showSources: event.target.checked})}
                    />
                    Show sources to visitors
                  </label>
                )}
              </SettingsRow>
              <SettingsRow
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
              </SettingsRow>
              {shorterHistory && (
                <div className="p-(--pad)">
                  <Alert tone="warning">
                    Saving deletes visitor history older than {values.historyRetentionDays}{' '}
                    {Number(values.historyRetentionDays) === 1 ? 'day' : 'days'} immediately.
                  </Alert>
                </div>
              )}
            </>
          )}
          {section === 'widget' && (
            <>
              <SettingsRow
                label="Allowed websites"
                hint={`Add up to ${MAX_ORIGINS} websites without page paths. For local testing, include the port, e.g. http://localhost:3000.`}
              >
                {(props) => (
                  <WebsiteInputs
                    id={props.id}
                    describedBy={props['aria-describedby']}
                    fields={values.allowedOrigins}
                    onChange={(allowedOrigins) => change({allowedOrigins})}
                    normalize={normalizeOrigin}
                    limit={MAX_ORIGINS}
                  />
                )}
              </SettingsRow>
              {saved.published && saved.liveRelease !== null ? (
                <CopyField row label="Embed code" multiline value={widgetSnippet(orgId)} hint="Paste before </body> on each allowed website." />
              ) : (
                <p className="p-(--pad) text-sm text-muted">
                  Turn on public access in{' '}
                  <Link to="/assistant#sharing" className="text-fg underline">
                    Sharing
                  </Link>{' '}
                  to get the embed code.
                </p>
              )}
            </>
          )}
        </fieldset>
        {saveError && (
          <div className="border-t border-border p-(--pad)">
            <Alert tone="danger" title="Changes were not saved">
              {saveError}
            </Alert>
          </div>
        )}
        <CardFooter className="flex-wrap justify-end">
          <span role="status" className="mr-auto text-xs text-muted">
            {dirty ? 'Unsaved changes' : justSaved ? (section === 'answers' ? 'Saved to draft' : 'Changes saved') : ''}
          </span>
          {dirty && (
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => {
                setEdits({});
                setSaveError('');
              }}
            >
              Discard changes
            </Button>
          )}
          <Button type="submit" variant={dirty ? 'primary' : 'outline'} loading={saving} disabled={!valid || !dirty || disabled}>
            Save changes
          </Button>
        </CardFooter>
      </Card>
    </form>
  );
}

function AnswerModel({
  current,
  defaultModel,
  error,
  onChange,
}: {
  current: string;
  defaultModel?: string;
  error?: string;
  onChange: (model: string) => void;
}) {
  const models = useProviderModels();
  const choices = modelChoiceOptions(current, models);
  const model = choices.find((item) => item.value === defaultModel)?.label ?? defaultModel;
  const options = [{value: DEFAULT_MODEL_VALUE, label: model ? `Organization default · ${model}` : 'Organization default'}, ...choices];
  return (
    <SettingsRow
      label="Answer model"
      error={error}
      hint={
        <>
          Use the model from{' '}
          <Link to="/settings#provider" className="text-fg underline">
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
    </SettingsRow>
  );
}
