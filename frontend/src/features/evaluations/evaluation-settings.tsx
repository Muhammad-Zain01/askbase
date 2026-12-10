import {useProviderModels} from '@/features/settings/use-provider-models';
import {useState, type FormEvent} from 'react';
import {errorMessage} from '@/lib/api/http';
import {METRICS, type EvalSettings, type MetricId} from '@/lib/api/evaluations';
import {modelChoiceOptions} from '@/features/settings/chat-models';
import {Alert} from '@/ui/alert';
import {Button} from '@/ui/button';
import {Card, CardContent, CardHeader} from '@/ui/card';
import {InfoTip} from '@/ui/info-tip';
import {Field, Input} from '@/ui/input';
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
const NUMBER_UNITS: Partial<Record<NumberField, string>> = {timeout: 'seconds'};

/** The settings every new question set and run starts from. Reports keep the settings they were run with. */
export function EvaluationSettings({saved, onSave}: {saved: EvalSettings; onSave: (settings: EvalSettings) => Promise<void>}) {
  const providerModels = useProviderModels();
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
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5">
      <Card>
        <CardHeader title="Models" info="Two models do two jobs. Generating and judging use paid model calls through your OpenRouter key." />
        <CardContent className="space-y-4">
          <Field label="Question writer" error={shown('generator_model')} info="Reads your document and writes the questions, expected answers and quotes.">
            {(props) => <Select {...props} value={form.generator_model} onValueChange={(generator_model) => change({generator_model})} options={modelChoiceOptions(saved.generator_model, providerModels)} />}
          </Field>
          <Field
            label="Judge"
            error={shown('judge_model')}
            info="Scores every answer. Use a strong model: a weak judge gives unreliable scores. Changing it means new reports can’t be compared with old ones."
          >
            {(props) => <Select {...props} value={form.judge_model} onValueChange={(judge_model) => change({judge_model})} options={modelChoiceOptions(saved.judge_model, providerModels)} />}
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Scores to measure" info="Each score needs a judge call per question, so fewer scores cost less." />
        <CardContent>
          <fieldset>
            <legend className="sr-only">Scores to measure</legend>
            <div className="divide-y divide-border rounded-md border border-border">
              {METRICS.map((metric) => {
                const info = metricInfo(metric);
                return (
                  <div key={metric} className="flex items-center gap-3 px-4">
                    <label className="flex flex-1 cursor-pointer items-center gap-3 py-3">
                      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={form.metrics.includes(metric)} onChange={(event) => toggle(metric, event.target.checked)} />
                      <span className="font-medium">{info.label}</span>
                      <span className="ml-auto text-xs text-muted">{info.about}</span>
                    </label>
                    <InfoTip label={info.label}>
                      <p>{info.question}</p>
                    </InfoTip>
                  </div>
                );
              })}
            </div>
            {shown('metrics') ? <p className="mt-2 text-xs text-danger">{errors.metrics}</p> : null}
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Limits" />
        <CardContent className="grid gap-4 sm:grid-cols-2">
          {(Object.keys(LIMITS) as NumberField[]).map((field) => (
            <Field key={field} label={LIMITS[field].label} error={shown(field)} info={NUMBER_HINTS[field]}>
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
                />
              )}
            </Field>
          ))}
        </CardContent>
      </Card>

      {error ? (
        <Alert tone="danger" title="Settings were not saved">
          {error}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted">{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</p>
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
      </div>
    </form>
  );
}
