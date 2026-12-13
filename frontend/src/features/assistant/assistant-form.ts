// The assistant form's rules: what is typed, whether it is valid, and what changed. Mirrors
// backend/app/schemas/assistant.py, so mistakes show before saving.
import {MAX_INSTRUCTIONS, MAX_ORIGINS, RETENTION_MAX, RETENTION_MIN, TOP_K_MAX, TOP_K_MIN, type Assistant, type AssistantChanges} from '@/lib/api/assistant';

/** What is in the fields, as typed. A blank model means "the organization's model"; origins are one per line. */
export interface AssistantFormValues {
  instructions: string;
  chatModel: string;
  topK: string;
  showSources: boolean;
  allowedOrigins: string;
  historyRetentionDays: string;
}

export type AssistantFormErrors = Partial<Record<keyof AssistantFormValues, string>>;

export function formFromAssistant(assistant: Assistant): AssistantFormValues {
  return {instructions: assistant.instructions, chatModel: assistant.chatModel ?? '', topK: String(assistant.topK), showSources: assistant.showSources, allowedOrigins: assistant.allowedOrigins.join('\n'), historyRetentionDays: String(assistant.historyRetentionDays)};
}

/** `https://example.com` for a website address, or null when it is not a bare origin (a path, another scheme...). */
export function normalizeOrigin(value: string): string | null {
  const text = value.trim();
  if (!/^https?:\/\//i.test(text)) return null;
  try {
    const url = new URL(text);
    return (url.pathname === '/' || url.pathname === '') && !url.search && !url.hash && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

/** The lines of the origins field: the origins in order without repeats, and the lines that are not origins. */
export function parseOrigins(text: string): {origins: string[]; invalid: string[]} {
  const origins = new Set<string>();
  const invalid: string[] = [];
  for (const line of text.split(/[\n,]/).map((item) => item.trim()).filter(Boolean)) {
    const origin = normalizeOrigin(line);
    if (origin) origins.add(origin);
    else invalid.push(line);
  }
  return {origins: [...origins], invalid};
}

export function validateAssistant(values: AssistantFormValues): AssistantFormErrors {
  const errors: AssistantFormErrors = {};
  if (values.instructions.trim().length > MAX_INSTRUCTIONS) errors.instructions = `Use at most ${MAX_INSTRUCTIONS} characters.`;
  const model = values.chatModel.trim();
  if (model && (!model.includes('/') || /\s/.test(model))) errors.chatModel = 'Use a provider/model identifier, for example openai/gpt-6-luna.';
  const topK = values.topK.trim();
  if (!/^\d+$/.test(topK) || Number(topK) < TOP_K_MIN || Number(topK) > TOP_K_MAX) errors.topK = `Enter a whole number from ${TOP_K_MIN} to ${TOP_K_MAX}.`;
  const days = values.historyRetentionDays.trim();
  if (!/^\d+$/.test(days) || Number(days) < RETENTION_MIN || Number(days) > RETENTION_MAX) errors.historyRetentionDays = `Enter a whole number of days from ${RETENTION_MIN} to ${RETENTION_MAX}.`;
  const {origins, invalid} = parseOrigins(values.allowedOrigins);
  if (invalid.length) errors.allowedOrigins = `${invalid[0]} is not a website address. Use a form such as https://example.com, one per line.`;
  else if (origins.length > MAX_ORIGINS) errors.allowedOrigins = `Allow at most ${MAX_ORIGINS} websites.`;
  return errors;
}

/** What to send: only the fields that differ from the saved assistant. Call it with valid values. */
export function assistantChanges(saved: Assistant, values: AssistantFormValues): AssistantChanges {
  const changes: AssistantChanges = {};
  const instructions = values.instructions.trim();
  if (values.instructions !== saved.instructions && instructions !== saved.instructions) changes.instructions = instructions;
  const chatModel = values.chatModel.trim() || null;
  if (chatModel !== saved.chatModel) changes.chatModel = chatModel;
  if (Number(values.topK) !== saved.topK) changes.topK = Number(values.topK);
  if (values.showSources !== saved.showSources) changes.showSources = values.showSources;
  const savedSites = saved.allowedOrigins.join('\n');
  if (values.allowedOrigins !== savedSites) {
    const origins = parseOrigins(values.allowedOrigins).origins;
    if (origins.join('\n') !== savedSites) changes.allowedOrigins = origins;
  }
  if (Number(values.historyRetentionDays) !== saved.historyRetentionDays) changes.historyRetentionDays = Number(values.historyRetentionDays);
  return changes;
}
