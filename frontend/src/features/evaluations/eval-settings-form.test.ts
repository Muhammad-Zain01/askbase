import {describe, expect, it} from 'vitest';
import type {EvalSettings} from '@/lib/api/evaluations';
import {evalSettingsFromForm, formFromEvalSettings, isEvalSettingsDirty, sectionWithError, validateEvalSettings} from './eval-settings-form';

const saved: EvalSettings = {generator_provider: 'openrouter', judge_provider: 'openrouter', generator_model: 'openai/gpt-6-luna', judge_model: 'openai/gpt-6-luna', question_count: 25, metrics: ['context_precision', 'faithfulness'], timeout: 60, retries: 2, concurrency: 2};

describe('validateEvalSettings', () => {
  it('accepts the saved settings', () => {
    expect(validateEvalSettings(formFromEvalSettings(saved))).toEqual({});
  });

  it('keeps every number inside the backend limits', () => {
    const form = {...formFromEvalSettings(saved), question_count: '51', timeout: '9', retries: '4', concurrency: '0'};
    expect(Object.keys(validateEvalSettings(form)).sort()).toEqual(['concurrency', 'question_count', 'retries', 'timeout']);
    expect(validateEvalSettings({...form, question_count: '50', timeout: '180', retries: '0', concurrency: '4'})).toEqual({});
    expect(validateEvalSettings({...formFromEvalSettings(saved), timeout: '12.5'}).timeout).toBeDefined();
  });

  it('needs provider/model identifiers and at least one metric', () => {
    const form = {...formFromEvalSettings(saved), judge_model: 'gpt-6', generator_model: 'a/b c', metrics: []};
    expect(validateEvalSettings(form)).toMatchObject({judge_model: expect.any(String), generator_model: expect.any(String), metrics: 'Choose at least one metric.'});
  });
});

describe('sectionWithError', () => {
  it('opens the first tab with a mistake', () => {
    const form = formFromEvalSettings(saved);
    expect(sectionWithError(validateEvalSettings({...form, retries: '9'}))).toBe('limits');
    expect(sectionWithError(validateEvalSettings({...form, retries: '9', metrics: []}))).toBe('scores');
    expect(sectionWithError(validateEvalSettings({...form, metrics: [], judge_model: ''}))).toBe('models');
  });
});

describe('evalSettingsFromForm', () => {
  it('turns the typed values into settings, with metrics in their usual order', () => {
    const form = {...formFromEvalSettings(saved), question_count: ' 10 ', metrics: ['faithfulness' as const, 'context_precision' as const]};
    expect(evalSettingsFromForm(form)).toEqual({...saved, question_count: 10, metrics: ['context_precision', 'faithfulness']});
  });
});

describe('isEvalSettingsDirty', () => {
  it('is clean until something changes, and ignores the order metrics were ticked in', () => {
    const form = formFromEvalSettings(saved);
    expect(isEvalSettingsDirty(saved, form)).toBe(false);
    expect(isEvalSettingsDirty(saved, {...form, metrics: ['faithfulness', 'context_precision']})).toBe(false);
    expect(isEvalSettingsDirty(saved, {...form, timeout: '90'})).toBe(true);
  });
});
