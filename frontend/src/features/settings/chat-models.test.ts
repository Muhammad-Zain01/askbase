import {describe, expect, it} from 'vitest';
import {CHAT_MODELS, chatModelOptions, DEFAULT_MODEL_VALUE, modelChoiceOptions} from './chat-models';

describe('chatModelOptions', () => {
  it('puts the default first and does not list the default model again', () => {
    const options = chatModelOptions('openai/gpt-6-luna', null);
    expect(options[0]).toEqual({value: DEFAULT_MODEL_VALUE, label: 'Default · GPT-6 Luna', detail: 'openai/gpt-6-luna'});
    expect(options.filter((option) => option.value === 'openai/gpt-6-luna')).toEqual([]);
    expect(options).toHaveLength(CHAT_MODELS.length);
  });

  it('groups models by provider and shows the id beside the name', () => {
    const sonnet = chatModelOptions('openai/gpt-6-luna', null).find((option) => option.value === 'anthropic/claude-sonnet-5.5');
    expect(sonnet).toEqual({value: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5', detail: 'anthropic/claude-sonnet-5.5', group: 'Anthropic'});
  });

  it('keeps a saved model that is not in the list', () => {
    const options = chatModelOptions('openai/gpt-6-luna', 'acme/custom-model');
    expect(options[1]).toEqual({value: 'acme/custom-model', label: 'acme/custom-model', group: 'Current'});
  });

  it('labels an unknown default by its id', () => {
    expect(chatModelOptions('acme/house-model', null)[0]?.label).toBe('Default · acme/house-model');
  });

  it('has no duplicate ids', () => {
    expect(new Set(CHAT_MODELS.map((model) => model.id)).size).toBe(CHAT_MODELS.length);
  });
});

describe('modelChoiceOptions', () => {
  it('lists every known model, including the default one, with no "default" entry', () => {
    const options = modelChoiceOptions('openai/gpt-6-luna');
    expect(options).toHaveLength(CHAT_MODELS.length);
    expect(options.some((option) => option.value === DEFAULT_MODEL_VALUE)).toBe(false);
  });

  it('keeps a current model that is not in the list, first', () => {
    expect(modelChoiceOptions('acme/custom')[0]).toEqual({value: 'acme/custom', label: 'acme/custom', group: 'Current'});
  });
});
