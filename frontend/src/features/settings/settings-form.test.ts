import {describe, expect, it} from 'vitest';
import type {AppSettings} from '@/lib/api';
import {affectsIndex, formFromSettings, settingsChanges, validateSettings, type SettingsFormValues} from './settings-form';

const saved: AppSettings = {
  chatModel: null,
  provider: 'openrouter',
  embeddingProvider: 'openrouter', embeddingSlot: 'primary', previousIndex: null,
  credentials: [{provider: 'openrouter', slot: 'primary', roles: ['answers', 'embeddings']}],
  chatModels: ['openai/gpt-6-luna'],
  effectiveChatModel: 'openai/gpt-6-luna',
  defaultChatModel: 'openai/gpt-6-luna',
  embeddingModel: 'openai/text-embedding-3-small',
  embeddingModels: ['openai/text-embedding-3-small', 'openai/text-embedding-3-large'],
  chunkSize: 1000,
  chunkOverlap: 150,
  updatedAt: '2026-12-01T13:08:47+00:00',
};

const values = (changes: Partial<SettingsFormValues> = {}): SettingsFormValues => ({...formFromSettings(saved), ...changes});

describe('formFromSettings', () => {
  it('shows the default model as a blank field', () => {
    expect(formFromSettings(saved)).toEqual({provider: 'openrouter', apiKey: '', embeddingProvider: 'openrouter', embeddingSlot: 'primary', embeddingApiKey: '', chatModel: '', embeddingModel: 'openai/text-embedding-3-small', chunkSize: '1000', chunkOverlap: '150'});
  });
});

describe('validateSettings', () => {
  it('accepts the saved settings and a provider/model identifier', () => {
    expect(validateSettings(values())).toEqual({});
    expect(validateSettings(values({chatModel: ' anthropic/claude-opus-5-5 '}))).toEqual({});
  });

  it('rejects a model without a provider or with spaces', () => {
    expect(validateSettings(values({chatModel: 'gpt-6'})).chatModel).toMatch(/provider\/model/);
    expect(validateSettings(values({chatModel: 'openai/gpt 6'})).chatModel).toMatch(/provider\/model/);
  });

  it('keeps the chunk size within the backend limits', () => {
    expect(validateSettings(values({chunkSize: '199'})).chunkSize).toMatch(/200 to 8000/);
    expect(validateSettings(values({chunkSize: '8001'})).chunkSize).toBeDefined();
    expect(validateSettings(values({chunkSize: '12.5'})).chunkSize).toBeDefined();
    expect(validateSettings(values({chunkSize: '200', chunkOverlap: '0'}))).toEqual({});
  });

  it('needs the overlap to be smaller than the chunk size', () => {
    expect(validateSettings(values({chunkOverlap: '1000'})).chunkOverlap).toMatch(/smaller than the chunk size/);
    expect(validateSettings(values({chunkOverlap: '-1'})).chunkOverlap).toMatch(/whole number/);
    expect(validateSettings(values({chunkOverlap: '999'}))).toEqual({});
  });

  it('does not blame the overlap when the size itself is wrong', () => {
    expect(validateSettings(values({chunkSize: 'abc', chunkOverlap: '150'}))).toEqual({chunkSize: expect.any(String)});
  });
});

describe('affectsIndex', () => {
  it('is true for the embedding model and the chunking, false for the chat model', () => {
    expect(affectsIndex({embeddingModel: 'openai/text-embedding-3-large'})).toBe(true);
    expect(affectsIndex({chunkSize: 500})).toBe(true);
    expect(affectsIndex({chunkOverlap: 0})).toBe(true);
    expect(affectsIndex({chatModel: 'a/b'})).toBe(false);
    expect(affectsIndex({provider: 'openai'})).toBe(false);
    expect(affectsIndex({embeddingProvider: 'openai'})).toBe(true);
    expect(affectsIndex({embeddingSlot: 'embedding', embeddingApiKey: 'split'})).toBe(false);
    expect(affectsIndex({})).toBe(false);
  });
});

describe('settingsChanges', () => {
  it('keeps independent rotation and explicit reuse separate from chat', () => {
    expect(settingsChanges(saved, values({embeddingSlot: 'embedding', embeddingApiKey: 'second'})))
      .toEqual({embeddingSlot: 'embedding', embeddingApiKey: 'second'});
    expect(settingsChanges(saved, values({embeddingProvider: 'openai'})))
      .toEqual({embeddingProvider: 'openai', embeddingSlot: 'primary'});
    expect(settingsChanges(saved, values({provider: 'openai', apiKey: 'first'})))
      .toEqual({provider: 'openai', apiKey: 'first'});
  });

  it('is empty when nothing changed', () => {
    expect(settingsChanges(saved, values())).toEqual({});
  });

  it('sends only what changed, with a blank model as null', () => {
    expect(settingsChanges(saved, values({chunkSize: '1200'}))).toEqual({chunkSize: 1200});
    expect(settingsChanges({...saved, chatModel: 'openai/gpt-6'}, values({chatModel: '  '}))).toEqual({chatModel: null});
    expect(settingsChanges(saved, values({embeddingModel: 'openai/text-embedding-3-large'}))).toEqual({embeddingModel: 'openai/text-embedding-3-large'});
    expect(settingsChanges(saved, values({chatModel: ' openai/gpt-6 ', chunkOverlap: '200'}))).toEqual({chatModel: 'openai/gpt-6', chunkOverlap: 200});
  });
});
