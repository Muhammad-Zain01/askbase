import {describe, expect, it} from 'vitest';
import type {Assistant} from '@/lib/api/assistant';
import {assistantChanges, formFromAssistant, validateAssistant} from './answer-form';

const saved: Assistant = {instructions: '', chatModel: null, effectiveChatModel: 'openai/gpt-6-luna', topK: 5, showSources: true, historyRetentionDays: 90, updatedAt: 'now'};

describe('validateAssistant', () => {
  const values = formFromAssistant(saved);

  it('accepts the saved assistant', () => expect(validateAssistant(values)).toEqual({}));

  it('checks each field', () => {
    expect(validateAssistant({...values, topK: '0'}).topK).toBeDefined();
    expect(validateAssistant({...values, topK: '21'}).topK).toBeDefined();
    expect(validateAssistant({...values, topK: '2.5'}).topK).toBeDefined();
    expect(validateAssistant({...values, instructions: 'x'.repeat(2001)}).instructions).toBeDefined();
    expect(validateAssistant({...values, historyRetentionDays: '0'}).historyRetentionDays).toBeDefined();
    expect(validateAssistant({...values, historyRetentionDays: '3651'}).historyRetentionDays).toBeDefined();
    expect(validateAssistant({...values, historyRetentionDays: '30'}).historyRetentionDays).toBeUndefined();
    expect(validateAssistant({...values, chatModel: 'gpt'}).chatModel).toBeDefined();
  });
});

describe('assistantChanges', () => {
  const values = formFromAssistant(saved);

  it('is empty when nothing changed', () => expect(assistantChanges(saved, values)).toEqual({}));

  it('sends only what changed, and null to go back to the organization model', () => {
    expect(assistantChanges(saved, {...values, instructions: ' Be brief. ', topK: '8', chatModel: 'a/b'})).toEqual({
      instructions: 'Be brief.',
      topK: 8,
      chatModel: 'a/b',
    });
    expect(assistantChanges(saved, {...values, historyRetentionDays: '30'})).toEqual({historyRetentionDays: 30});
    expect(assistantChanges({...saved, chatModel: 'a/b'}, {...values, chatModel: ''})).toEqual({chatModel: null});
  });
});

it('does not rewrite the saved instructions while saving visitor preferences', () => {
  const existing = {...saved, instructions: 'Be concise. '};
  const values = {...formFromAssistant(existing), showSources: false};
  expect(assistantChanges(existing, values)).toEqual({showSources: false});
});
