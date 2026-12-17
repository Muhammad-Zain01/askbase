import {getSetupOptions} from '@/lib/api/setup';
import {useResource} from '@/lib/use-resource';
import {useAppSettings} from '@/features/settings/use-app-settings';
import {useId, useState, type FormEvent, type ReactNode} from 'react';
import {errorMessage} from '@/lib/api/http';
import {METRICS, type EvalSettings, type MetricId} from '@/lib/api/evaluations';
import {modelChoiceOptions} from '@/features/settings/chat-models';
import {Checkbox} from '@/ui/checkbox';
import {Alert} from '@/ui/alert';
import {Badge} from '@/ui/badge';
import {Button} from '@/ui/button';
import {Card, CardFooter, CardHeader} from '@/ui/card';
import {InfoTip} from '@/ui/info-tip';
import {Input} from '@/ui/input';
import {Select} from '@/ui/select';
import {toast} from '@/ui/toast';
import {evalSettingsFromForm, formFromEvalSettings, isEvalSettingsDirty, LIMITS, validateEvalSettings, type EvalSettingsForm, type NumberField} from './eval-settings-form';
import {metricInfo} from './metrics';

const NUMBER_HINTS: Record<NumberField, string> = {
  question_count: 'How many questions are suggested when you generate a set.',
  timeout: 'Seconds to wait for each model request.',
  retries: 'How often a failed model request is tried again before giving up.',
  concurrency: 'Model requests made at once while generating questions.',
};
/** One setting: its name and short description on the left, the control on the right. */
function SettingRow({label, description, error, children}: {label: string; description?: string; error?: string; children: (props: {id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean}) => ReactNode}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="grid gap-x-8 gap-y-2 px-(--pad) py-3.5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium">{label}</label>
        {description ? <p className="mt-0.5 text-xs text-muted">{description}</p> : null}
      </div>
      <div className="min-w-0 md:max-w-sm">
        {children({id, 'aria-describedby': error ? errorId : undefined, 'aria-invalid': error ? true : undefined})}
        {error ? <p id={errorId} className="mt-1 text-xs text-danger">{error}</p> : null}
      </div>
    </div>
  );
}

const NUMBER_UNITS: Partial<Record<NumberField, string>> = {timeout: 'seconds'};

/** The settings every new question set and run starts from. Reports keep the settings they were run with. */
export function EvaluationSettings({saved, onSave}: {saved: EvalSettings; onSave: (settings: EvalSettings) => Promise<void>}) {
  const options = useResource('setup-options', getSetupOptions);
  const {state} = useAppSettings();
  const providers = options.data?.providers.filter(({id, roles}) => roles.includes('generator')
    && roles.includes('judge') && state.status === 'loaded'
    && state.settings.credentials.some((key) => key.provider === id && key.slot === 'primary')) ?? [];
  const choices = providers.map(({id, name}) => ({value: id, label: name}));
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
    if (Object.keys(errors).length) return;
    setSaving(true);
    setError('');
    try {
      await onSave(evalSettingsFromForm(form));
      toast.success('Evaluation settings saved');
    } catch (caught) {
      setError(errorMessage(caught));
      setSaving(false);
    }
  };

  const toggle = (metric: MetricId, on: boolean) => change({metrics: on ? [...form.metrics, metric] : form.metrics.filter((m) => m !== metric)});

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
      <Card>
        <CardHeader title="Models" info="Two models do two jobs. Generating and judging use paid model calls through your OpenRouter key." />
        <div className="divide-y divide-border">
          <SettingRow label="Question writer provider" description="Uses the provider key saved in Settings.">
            {(props) => <Select {...props} value={form.generator_provider} options={choices} onValueChange={(id) => {
              const next = providers.find((item) => item.id === id);
              if (next) change({generator_provider: next.id, generator_model: next.chat_models[0]});
            }} />}
          </SettingRow>
          <SettingRow label="Question writer" description="Reads your document and writes the questions, expected answers and quotes." error={shown('generator_model')}>
            {(props) => <Select {...props} value={form.generator_model} onValueChange={(generator_model) => change({generator_model})} options={modelChoiceOptions(form.generator_model, providers.find((item) => item.id === form.generator_provider)?.chat_models ?? [])} />}
          </SettingRow>
          <SettingRow label="Judge provider" description="Uses the provider key saved in Settings.">
            {(props) => <Select {...props} value={form.judge_provider} options={choices} onValueChange={(id) => {
              const next = providers.find((item) => item.id === id);
              if (next) change({judge_provider: next.id, judge_model: next.chat_models[0]});
            }} />}
          </SettingRow>
          <SettingRow label="Judge" description="Scores every answer. Use a strong model: a weak judge gives unreliable scores. Changing it means new reports can’t be compared with old ones." error={shown('judge_model')}>
            {(props) => <Select {...props} value={form.judge_model} onValueChange={(judge_model) => change({judge_model})} options={modelChoiceOptions(form.judge_model, providers.find((item) => item.id === form.judge_provider)?.chat_models ?? [])} />}
          </SettingRow>
        </div>
      </Card>

      <Card>
        <CardHeader title="Scores to measure" info="Each score needs a judge call per question, so fewer scores cost less." />
        <fieldset>
          <legend className="sr-only">Scores to measure</legend>
          <div className="divide-y divide-border">
            {METRICS.map((metric) => {
              const info = metricInfo(metric);
              return (
                <div key={metric} className="flex items-center gap-2 px-(--pad)">
                  <label className="flex cursor-pointer items-center gap-3 py-2.5">
                    <Checkbox checked={form.metrics.includes(metric)} onCheckedChange={(checked) => toggle(metric, checked === true)} />
                    <span className="font-medium">{info.label}</span>
                  </label>
                  <InfoTip label={info.label}>
                    <p>{info.question}</p>
                  </InfoTip>
                  <Badge className="ml-auto">{info.about}</Badge>
                </div>
              );
            })}
          </div>
          {shown('metrics') ? <p className="border-t border-border px-(--pad) py-2 text-xs text-danger">{errors.metrics}</p> : null}
        </fieldset>
      </Card>

      <Card>
        <CardHeader title="Limits" />
        <div className="divide-y divide-border">
          {(Object.keys(LIMITS) as NumberField[]).map((field) => (
            <SettingRow key={field} label={LIMITS[field].label} description={NUMBER_HINTS[field]} error={shown(field)}>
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
            </SettingRow>
          ))}
        </div>
        <CardFooter className="justify-between">
          <p className="text-xs text-muted" aria-live="polite">{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</p>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              disabled={!dirty || saving}
              onClick={() => {
                setForm(formFromEvalSettings(saved));
                setSubmitted(false);
                setError('');
              }}
            >
              Discard changes
            </Button>
            <Button type="submit" loading={saving} disabled={!dirty}>
              Save settings
            </Button>
          </div>
        </CardFooter>
      </Card>

      {error ? (
        <Alert tone="danger" title="Settings were not saved">
          {error}
        </Alert>
      ) : null}
    </form>
  );
}
