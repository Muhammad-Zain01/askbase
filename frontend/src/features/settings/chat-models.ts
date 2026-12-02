// The models offered in Settings. Each is an OpenRouter chat model that supports structured output, which the
// backend needs (it reads each answer as JSON). Edit this list to offer others; ids come from openrouter.ai/models.
import type {SelectOption} from '@/ui/select';

export interface ChatModelChoice {
  id: string;
  name: string;
  provider: string;
}

export const CHAT_MODELS: readonly ChatModelChoice[] = [
  {id: 'openai/gpt-6-luna', name: 'GPT-6 Luna', provider: 'OpenAI'},
  {id: 'openai/gpt-6-luna-pro', name: 'GPT-6 Luna Pro', provider: 'OpenAI'},
  {id: 'openai/gpt-6.2-astra', name: 'GPT-6.2 Astra', provider: 'OpenAI'},
  {id: 'anthropic/claude-opus-5.5', name: 'Claude Opus 5.5', provider: 'Anthropic'},
  {id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', provider: 'Anthropic'},
  {id: 'anthropic/claude-haiku-5.5', name: 'Claude Haiku 5.5', provider: 'Anthropic'},
  {id: 'google/gemini-4-neon', name: 'Gemini 4 Neon', provider: 'Google'},
  {id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', provider: 'DeepSeek'},
  {id: 'mistralai/mistral-large-4-0', name: 'Mistral Large 4', provider: 'Mistral'},
  {id: 'qwen/qwen4-max', name: 'Qwen4 Max', provider: 'Qwen'},
  {id: 'meta-llama/llama-4-maverick', name: 'Llama 4 Maverick', provider: 'Meta'},
];

/** The select's value for "use the default model" (a select option cannot have an empty value). */
export const DEFAULT_MODEL_VALUE = 'default';

const nameOf = (id: string) => CHAT_MODELS.find((model) => model.id === id)?.name ?? id;

/**
 * The options for the model select: the default first, then the list grouped by provider. The default model is not
 * listed again, since choosing it by name would pin it instead of following the default. A saved model that is not in
 * the list (set through the API, say) is kept as an option, so the select can still show it.
 */
export function chatModelOptions(defaultModel: string, savedModel: string | null): SelectOption[] {
  const options: SelectOption[] = [{value: DEFAULT_MODEL_VALUE, label: `Default · ${nameOf(defaultModel)}`, detail: defaultModel}];
  if (savedModel && savedModel !== defaultModel && !CHAT_MODELS.some((model) => model.id === savedModel)) {
    options.push({value: savedModel, label: savedModel, group: 'Current'});
  }
  for (const model of CHAT_MODELS) {
    if (model.id !== defaultModel) options.push({value: model.id, label: model.name, detail: model.id, group: model.provider});
  }
  return options;
}

/** Options for choosing any one model (not "the default"): the known models grouped by provider, plus the current one if it is not listed. */
export function modelChoiceOptions(current: string): SelectOption[] {
  const options: SelectOption[] = CHAT_MODELS.map((model) => ({value: model.id, label: model.name, detail: model.id, group: model.provider}));
  if (current && !CHAT_MODELS.some((model) => model.id === current)) options.unshift({value: current, label: current, group: 'Current'});
  return options;
}
