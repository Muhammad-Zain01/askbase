import {getSetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {useAppSettings} from '@/features/settings/use-app-settings';
import {SettingsRow} from '@/features/settings/settings-row';
import {SettingsTabs} from '@/features/settings/settings-tabs';
import {useState, type FormEvent} from 'react';
import {useNavigate} from 'react-router';
import {errorMessage} from '@/lib/api/http';
import {METRICS, type EvalSettings, type MetricId} from '@/lib/api/evaluations';
import {modelChoiceOptions} from '@/features/settings/chat-models';
import {Checkbox} from '@/ui/checkbox';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Tile, TileHeader} from '@/ui/tile';
import {InfoTip} from '@/ui/info-tip';
import {Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {toast} from '@/ui/toast';
import {evalSettingsFromForm, formFromEvalSettings, isEvalSettingsDirty, LIMITS, sectionWithError, validateEvalSettings, type EvalSettingsForm, type EvalSettingsSection, type NumberField} from './eval-settings-form';
import {metricInfo} from './metrics';

const NUMBER_HINTS: Record<NumberField, string> = {
  question_count: 'The starting suggestion is capped at this number for longer documents. You can change it before generation.',
  timeout: 'Seconds to wait for each model request.',
  retries: 'How often a failed model request is tried again before giving up.',
  concurrency: 'Model requests made at once while generating questions.',
};
const NUMBERS = Object.keys(LIMITS) as NumberField[];
const NUMBER_UNITS: Partial<Record<NumberField, string>> = {timeout: 'seconds'};

const SECTIONS = [
  {value: 'models', label: 'Models'},
  {value: 'scores', label: 'Scores'},
  {value: 'limits', label: 'Limits'},
] satisfies {value: EvalSettingsSection; label: string}[];

/** The settings every new question set and run starts from. Reports keep the settings they were run with. */
export function EvaluationSettings({saved, onSave}: {saved: EvalSettings; onSave: (settings: EvalSettings) => Promise<void>}) {
  const options = useResource('setup-options', getSetupOptions);
  const {state} = useAppSettings();
  const providers = options.data?.providers.filter(({id, roles}) => roles.includes('generator')
    && roles.includes('judge') && state.status === 'loaded'
    && state.settings.credentials.some((key) => key.provider === id && key.slot === 'primary')) ?? [];
  const choices = providers.map(({id, name}) => ({value: id, label: name}));
  const navigate = useNavigate();
  const [form, setForm] = useState<EvalSettingsForm>(() => formFromEvalSettings(saved));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const errors = validateEvalSettings(form);
  const dirty = isEvalSettingsDirty(saved, form);
  const shown = (field: keyof EvalSettingsForm) => (submitted ? errors[field] : undefined);
  const change = (patch: Partial<EvalSettingsForm>) => {
    setForm((current) => ({...current, ...patch}));
    setError('');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) {
      // The mistake can be on another tab: open it.
      void navigate({hash: '#' + sectionWithError(errors)}, {preventScrollReset: true});
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave(evalSettingsFromForm(form));
      toast.success('Configuration saved');
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(false);
    }
  };

  const toggle = (metric: MetricId, on: boolean) => change({metrics: on ? [...form.metrics, metric] : form.metrics.filter((m) => m !== metric)});

  const model = (title: string, info: string, provider: 'generator_provider' | 'judge_provider', name: 'generator_model' | 'judge_model') => (
    <Tile aria-label={title}>
      <TileHeader title={title} info={info} />
      <div className="divide-y divide-border">
        <SettingsRow label="Provider" info="Uses the key saved in Settings. Each call is paid.">
          {(props) => <Select {...props} value={form[provider]} options={choices} onValueChange={(id) => {
            const next = providers.find((item) => item.id === id);
            if (next) change({[provider]: next.id, [name]: next.chat_models[0]});
          }} />}
        </SettingsRow>
        <SettingsRow label="Model" error={shown(name)}>
          {(props) => <Select {...props} value={form[name]} onValueChange={(value) => change({[name]: value})}
            options={modelChoiceOptions(form[name], providers.find((item) => item.id === form[provider])?.chat_models ?? [])} />}
        </SettingsRow>
      </div>
    </Tile>
  );

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-3.5 md:space-y-5">
      <SettingsTabs id="evaluation" label="Evaluation configuration" items={SECTIONS}>
        {(section) => (
          <>
            {/* One form: every tab stays mounted and is saved together. */}
            <div hidden={section !== 'models'} className="space-y-3.5 md:space-y-5">
              {model('Question writer', 'Reads your document and writes the questions, expected answers and quotes.', 'generator_provider', 'generator_model')}
              {model('Judge', 'Scores every answer. Use a strong model: a weak judge gives unreliable scores. Changing it means new reports can’t be compared with old ones.', 'judge_provider', 'judge_model')}
            </div>

            <div hidden={section !== 'scores'}>
              <Tile>
                <TileHeader title="Scores to measure" info="Each score needs a judge call per question, so fewer scores cost less." />
                <fieldset>
                  <legend className="sr-only">Scores to measure</legend>
                  <div className="divide-y divide-border">
                    {METRICS.map((metric) => {
                      const info = metricInfo(metric);
                      return (
                        <div key={metric} className="flex items-center gap-2">
                          <label className="flex cursor-pointer items-center gap-3 py-3.5">
                            <Checkbox checked={form.metrics.includes(metric)} onCheckedChange={(checked) => toggle(metric, checked === true)} />
                            <span className="font-medium">{info.label}</span>
                          </label>
                          <InfoTip label={info.label}>{info.question}</InfoTip>
                          <Badge className="ml-auto">{info.about}</Badge>
                        </div>
                      );
                    })}
                  </div>
                  {shown('metrics') ? <p className="pt-2 text-xs text-danger">{errors.metrics}</p> : null}
                </fieldset>
              </Tile>
            </div>

            <div hidden={section !== 'limits'}>
              <Tile aria-label="Limits">
                <div className="divide-y divide-border">
                  {NUMBERS.map((field) => (
                    <SettingsRow key={field} label={LIMITS[field].label} info={NUMBER_HINTS[field]} error={shown(field)}>
                      {(props) => (
                        <Input
                          {...props}
                          type="number"
                          inputMode="numeric"
                          min={LIMITS[field].min}
                          max={LIMITS[field].max}
                          value={form[field]}
                          onChange={(event) => change({[field]: event.target.value})}
                          trailing={NUMBER_UNITS[field]}
                          className="max-w-40"
                        />
                      )}
                    </SettingsRow>
                  ))}
                </div>
              </Tile>
            </div>
          </>
        )}
      </SettingsTabs>

      {error ? (
        <Alert tone="danger" title="Configuration was not saved">
          {error}
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <p className="mr-auto text-xs text-muted max-sm:basis-full" aria-live="polite">{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</p>
        {dirty && (
          <Button
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setForm(formFromEvalSettings(saved));
              setSubmitted(false);
              setError('');
            }}
          >
            Discard changes
          </Button>
        )}
        <Button type="submit" variant={dirty ? 'primary' : 'outline'} loading={saving} disabled={!dirty}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
