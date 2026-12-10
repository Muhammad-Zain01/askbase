import {describe, expect, it} from 'vitest';
import {modelChoiceOptions} from './chat-models';

describe('modelChoiceOptions', () => {
  it('shows only the selected provider catalog and labels known models', () => {
    const options = modelChoiceOptions('', ['anthropic/claude-sonnet-5.5']);
    expect(options).toEqual([{value: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5',
      detail: 'anthropic/claude-sonnet-5.5', group: 'Anthropic'}]);
  });

  it('keeps an existing model outside the curated catalog', () => {
    expect(modelChoiceOptions('acme/custom', ['openai/gpt-6-luna'])[0]).toEqual({
      value: 'acme/custom', label: 'acme/custom', group: 'Current',
    });
  });
});
