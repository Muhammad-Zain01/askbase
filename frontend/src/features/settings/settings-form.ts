// The Settings form's rules: what is typed, whether it is valid, and what changed. Mirrors the backend's checks in
// backend/app/schemas/settings.py and settings_repository.py, so mistakes show before saving.
import type {AppSettings, SettingsChanges} from '@/lib/api';

import type {ProviderId} from '@/lib/api/setup';

export const CHUNK_SIZE_MIN = 200;
export const CHUNK_SIZE_MAX = 8000;
export const MAX_MODEL_LENGTH = 200;

/** What is in the fields, as typed. A blank model means "use the default". */
export interface SettingsFormValues {
  provider: ProviderId;
  apiKey: string;
  chatModel: string;
  embeddingProvider: ProviderId;
  embeddingSlot: 'primary' | 'embedding';
  embeddingApiKey: string;
  embeddingModel: string;
  chunkSize: string;
  chunkOverlap: string;
}

export type SettingsFormErrors = Partial<Record<keyof SettingsFormValues, string>>;

export function formFromSettings(settings: AppSettings): SettingsFormValues {
  return {provider: settings.provider, apiKey: '', embeddingApiKey: '', embeddingProvider: settings.embeddingProvider,
    embeddingSlot: settings.embeddingSlot, chatModel: settings.chatModel ?? '', embeddingModel: settings.embeddingModel, chunkSize: String(settings.chunkSize), chunkOverlap: String(settings.chunkOverlap)};
}

/** A whole number, or null for anything else ('', '12.5', '1e3', 'abc'). */
function wholeNumber(value: string): number | null {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

export function validateSettings(values: SettingsFormValues): SettingsFormErrors {
  const errors: SettingsFormErrors = {};

  if (/[^!-~]/.test(values.apiKey.trim())) errors.apiKey = 'Enter the API key without spaces.';
  if (/[^!-~]/.test(values.embeddingApiKey.trim())) errors.embeddingApiKey = 'Enter the API key without spaces.';
  const model = values.chatModel.trim();
  if (model.length > MAX_MODEL_LENGTH) errors.chatModel = `Use at most ${MAX_MODEL_LENGTH} characters.`;
  else if (model && (!model.includes('/') || /\s/.test(model))) errors.chatModel = 'Use a provider/model identifier, for example openai/gpt-6-luna.';

  const size = wholeNumber(values.chunkSize);
  if (size === null || size < CHUNK_SIZE_MIN || size > CHUNK_SIZE_MAX) {
    errors.chunkSize = `Enter a whole number from ${CHUNK_SIZE_MIN} to ${CHUNK_SIZE_MAX}.`;
  }

  const overlap = wholeNumber(values.chunkOverlap);
  if (overlap === null) errors.chunkOverlap = 'Enter a whole number, 0 or more.';
  else if (size !== null && !errors.chunkSize && overlap >= size) errors.chunkOverlap = 'Overlap must be smaller than the chunk size.';

  return errors;
}

/** True when saving these changes means every document must be indexed again (the backend queues that job). */
export const affectsIndex = (changes: SettingsChanges) =>
  changes.embeddingProvider !== undefined || changes.embeddingModel !== undefined || changes.chunkSize !== undefined || changes.chunkOverlap !== undefined;

/** Only the fields that differ from what is saved, ready to send. Assumes the values are valid. */
export function settingsChanges(saved: AppSettings, values: SettingsFormValues): SettingsChanges {
  const changes: SettingsChanges = {};
  if (values.provider !== saved.provider) changes.provider = values.provider;
  if (values.apiKey.trim()) changes.apiKey = values.apiKey.trim();
  const model = values.chatModel.trim() || null;
  if (model !== saved.chatModel) changes.chatModel = model;
  if (values.embeddingProvider !== saved.embeddingProvider) changes.embeddingProvider = values.embeddingProvider;
  if (changes.embeddingProvider || values.embeddingSlot !== saved.embeddingSlot) changes.embeddingSlot = values.embeddingSlot;
  if (values.embeddingSlot === 'embedding' && values.embeddingApiKey.trim()) changes.embeddingApiKey = values.embeddingApiKey.trim();
  if (values.embeddingModel !== saved.embeddingModel) changes.embeddingModel = values.embeddingModel;
  const size = Number(values.chunkSize.trim());
  if (size !== saved.chunkSize) changes.chunkSize = size;
  const overlap = Number(values.chunkOverlap.trim());
  if (overlap !== saved.chunkOverlap) changes.chunkOverlap = overlap;
  return changes;
}
