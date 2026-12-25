// The rules for the evaluation settings form. They mirror the backend's limits (schemas/evaluation.py), so a mistake
// shows up next to its field instead of as a refused save.
import {METRICS, type EvalSettings, type MetricId} from '@/lib/api/evaluations';

export const LIMITS = {
  question_count: {min: 1, max: 50, label: 'Default number of questions'},
  timeout: {min: 10, max: 180, label: 'Request timeout'},
  retries: {min: 0, max: 3, label: 'Request retries'},
  concurrency: {min: 1, max: 4, label: 'Generation concurrency'},
} as const;

export type NumberField = keyof typeof LIMITS;

/** What is in the fields, as typed. Numbers stay text so a half-typed value does not jump around. */
export interface EvalSettingsForm extends Pick<EvalSettings, 'generator_provider' | 'judge_provider'> {
  generator_model: string;
  judge_model: string;
  question_count: string;
  timeout: string;
  retries: string;
  concurrency: string;
  metrics: MetricId[];
}

export type EvalSettingsErrors = Partial<Record<keyof EvalSettingsForm, string>>;

export type EvalSettingsSection = 'models' | 'scores' | 'limits';

/** The tab that holds the first field to correct. */
export const sectionWithError = (errors: EvalSettingsErrors): EvalSettingsSection =>
  errors.generator_model || errors.judge_model ? 'models' : errors.metrics ? 'scores' : 'limits';

export const formFromEvalSettings = (settings: EvalSettings): EvalSettingsForm => ({
  generator_provider: settings.generator_provider,
  judge_provider: settings.judge_provider,
  generator_model: settings.generator_model,
  judge_model: settings.judge_model,
  question_count: String(settings.question_count),
  timeout: String(settings.timeout),
  retries: String(settings.retries),
  concurrency: String(settings.concurrency),
  metrics: settings.metrics,
});

const wholeNumber = (value: string) => (/^\d+$/.test(value.trim()) ? Number(value.trim()) : null);
const validModel = (value: string) => value.includes('/') && !/\s/.test(value);

export function validateEvalSettings(form: EvalSettingsForm): EvalSettingsErrors {
  const errors: EvalSettingsErrors = {};
  for (const field of ['generator_model', 'judge_model'] as const) {
    const value = form[field].trim();
    if (!value || !validModel(value) || value.length > 200) errors[field] = 'Choose a model, or use a provider/model identifier such as openai/gpt-6-luna.';
  }
  for (const field of Object.keys(LIMITS) as NumberField[]) {
    const {min, max} = LIMITS[field];
    const value = wholeNumber(form[field]);
    if (value === null || value < min || value > max) errors[field] = `Enter a whole number from ${min} to ${max}.`;
  }
  if (!form.metrics.length) errors.metrics = 'Choose at least one metric.';
  return errors;
}

/** The settings to save. Assumes the form is valid. Metrics keep their canonical order. */
export function evalSettingsFromForm(form: EvalSettingsForm): EvalSettings {
  return {
    generator_provider: form.generator_provider,
    judge_provider: form.judge_provider,
    generator_model: form.generator_model.trim(),
    judge_model: form.judge_model.trim(),
    question_count: Number(form.question_count),
    timeout: Number(form.timeout),
    retries: Number(form.retries),
    concurrency: Number(form.concurrency),
    metrics: METRICS.filter((metric) => form.metrics.includes(metric)),
  };
}

export const isEvalSettingsDirty = (saved: EvalSettings, form: EvalSettingsForm) => JSON.stringify(formFromEvalSettings(saved)) !== JSON.stringify({...form, metrics: METRICS.filter((m) => form.metrics.includes(m))});
