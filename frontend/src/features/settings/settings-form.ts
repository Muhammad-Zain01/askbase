// The Settings form's rules: what is typed, whether it is valid, and what changed. Mirrors the backend's checks in
// backend/app/schemas/settings.py and settings_repository.py, so mistakes show before saving.
import type {AppSettings, SettingsChanges} from '@/lib/api';

export const CHUNK_SIZE_MIN = 200;
export const CHUNK_SIZE_MAX = 8000;
export const MAX_MODEL_LENGTH = 200;

/** What is in the fields, as typed. A blank model means "use the default". */
export interface SettingsFormValues {
  chatModel: string;
  chunkSize: string;
  chunkOverlap: string;
}

export type SettingsFormErrors = Partial<Record<keyof SettingsFormValues, string>>;

export function formFromSettings(settings: AppSettings): SettingsFormValues {
  return {chatModel: settings.chatModel ?? '', chunkSize: String(settings.chunkSize), chunkOverlap: String(settings.chunkOverlap)};
}

/** A whole number, or null for anything else ('', '12.5', '1e3', 'abc'). */
function wholeNumber(value: string): number | null {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

export function validateSettings(values: SettingsFormValues): SettingsFormErrors {
  const errors: SettingsFormErrors = {};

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

/** Only the fields that differ from what is saved, ready to send. Assumes the values are valid. */
export function settingsChanges(saved: AppSettings, values: SettingsFormValues): SettingsChanges {
  const changes: SettingsChanges = {};
  const model = values.chatModel.trim() || null;
  if (model !== saved.chatModel) changes.chatModel = model;
  const size = Number(values.chunkSize.trim());
  if (size !== saved.chunkSize) changes.chunkSize = size;
  const overlap = Number(values.chunkOverlap.trim());
  if (overlap !== saved.chunkOverlap) changes.chunkOverlap = overlap;
  return changes;
}
