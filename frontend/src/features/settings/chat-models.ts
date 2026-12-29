import type {SelectOption} from '@/ui/select';

export interface ChatModelChoice {
  id: string;
  name: string;
  provider: string;
}

const CHAT_MODELS: readonly ChatModelChoice[] = [
  {id: 'openai/gpt-5-mini', name: 'GPT-5 mini', provider: 'OpenAI'},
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

/** A model's own name, or its id when it is not a known one. */
export const modelName = (id: string) => CHAT_MODELS.find((model) => model.id === id)?.name ?? id;

/** Options for choosing any one model (not "the default"): the known models grouped by provider, plus the current one if it is not listed. */
export function modelChoiceOptions(current: string, modelIds: string[]): SelectOption[] {
  const options: SelectOption[] = modelIds.map((id) => ({
    value: id, label: modelName(id), detail: id, group: CHAT_MODELS.find((model) => model.id === id)?.provider,
  }));
  if (current && !modelIds.includes(current)) options.unshift({value: current, label: current, group: 'Current'});
  return options;
}
