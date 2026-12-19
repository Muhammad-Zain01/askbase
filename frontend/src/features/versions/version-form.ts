// The rules of the version dialogs. Mirrors backend/app/schemas/version.py, so mistakes show before saving.
import {MAX_INSTRUCTIONS, TOP_K_MAX, TOP_K_MIN} from '@/lib/api/assistant';
import {MAX_VERSION_NAME, MAX_VERSION_NOTE, type Version, type VersionAnswerChanges} from '@/lib/api/versions';
import {selectionFromVersion, type ToolSelection} from './version-tools';

export interface VersionFormValues {
  name: string;
  note: string;
  instructions: string;
  chatModel: string;
  topK: string;
  tools: ToolSelection;
}

export type VersionFormErrors = Partial<Record<Exclude<keyof VersionFormValues, 'tools'>, string>>;

/** A new version starts from its source: its settings are what Save as new version offers to change. */
export function formFromVersion(source?: Version): VersionFormValues {
  return {
    name: '', note: '',
    instructions: source?.settings.instructions ?? '', chatModel: source?.settings.chatModel ?? '', topK: String(source?.settings.topK ?? ''),
    tools: selectionFromVersion(source),
  };
}

/** `answers` is true when the answer settings are part of the form (Save as new version). */
export function validateVersion(values: VersionFormValues, answers: boolean): VersionFormErrors {
  const errors: VersionFormErrors = {};
  const name = values.name.trim();
  if (!name) errors.name = 'Give the version a name.';
  else if (name.length > MAX_VERSION_NAME) errors.name = `Use at most ${MAX_VERSION_NAME} characters.`;
  if (values.note.trim().length > MAX_VERSION_NOTE) errors.note = `Use at most ${MAX_VERSION_NOTE} characters.`;
  if (answers) {
    if (values.instructions.trim().length > MAX_INSTRUCTIONS) errors.instructions = `Use at most ${MAX_INSTRUCTIONS} characters.`;
    const model = values.chatModel.trim();
    if (!model || !model.includes('/') || /\s/.test(model)) errors.chatModel = 'Use a provider/model identifier, for example openai/gpt-6-luna.';
    const topK = values.topK.trim();
    if (!/^\d+$/.test(topK) || Number(topK) < TOP_K_MIN || Number(topK) > TOP_K_MAX) errors.topK = `Enter a whole number from ${TOP_K_MIN} to ${TOP_K_MAX}.`;
  }
  return errors;
}

/** Only the answer settings that differ from the source version. Call it with valid values. */
export function answerChanges(source: Version, values: VersionFormValues): VersionAnswerChanges {
  const changes: VersionAnswerChanges = {};
  const instructions = values.instructions.trim();
  if (instructions !== source.settings.instructions) changes.instructions = instructions;
  const chatModel = values.chatModel.trim();
  if (chatModel !== source.settings.chatModel) changes.chatModel = chatModel;
  if (Number(values.topK) !== source.settings.topK) changes.topK = Number(values.topK);
  return changes;
}
