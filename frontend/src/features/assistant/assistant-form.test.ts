import {describe, expect, it} from 'vitest';
import type {Assistant} from '@/lib/api/assistant';
import {assistantChanges, formFromAssistant, normalizeOrigin, parseOrigins, validateAssistant} from './assistant-form';

const saved: Assistant = {instructions: '', chatModel: null, effectiveChatModel: 'openai/gpt-6-luna', topK: 5, published: false, showSources: true, allowedOrigins: ['https://example.com'], historyRetentionDays: 90, liveRelease: null, updatedAt: 'now'};

describe('origins', () => {
  it('accepts a scheme, a host and an optional port', () => {
    expect(normalizeOrigin('https://Example.com')).toBe('https://example.com');
    expect(normalizeOrigin(' http://localhost:3000/ ')).toBe('http://localhost:3000');
  });

  it('refuses anything else', () => {
    for (const value of ['example.com', '*', 'ftp://example.com', 'https://example.com/chat', 'https://example.com?a=1', 'https://user@example.com', 'javascript:alert(1)']) {
      expect(normalizeOrigin(value), value).toBeNull();
    }
  });

  it('reads one per line or comma, drops repeats and reports the bad ones', () => {
    expect(parseOrigins('https://a.com\nhttps://A.com/, http://b.com\n\nnope')).toEqual({origins: ['https://a.com', 'http://b.com'], invalid: ['nope']});
  });
});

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
    expect(validateAssistant({...values, allowedOrigins: 'example.com'}).allowedOrigins).toContain('example.com');
    expect(validateAssistant({...values, allowedOrigins: Array.from({length: 21}, (_, n) => `https://s${n}.com`).join('\n')}).allowedOrigins).toBeDefined();
  });
});

describe('assistantChanges', () => {
  const values = formFromAssistant(saved);

  it('is empty when nothing changed', () => expect(assistantChanges(saved, values)).toEqual({}));

  it('sends only what changed, and null to go back to the organization model', () => {
    expect(assistantChanges(saved, {...values, instructions: ' Be brief. ', topK: '8', chatModel: 'a/b', allowedOrigins: 'https://example.com\nhttp://localhost:3000'})).toEqual({
      instructions: 'Be brief.',
      topK: 8,
      chatModel: 'a/b',
      allowedOrigins: ['https://example.com', 'http://localhost:3000'],
    });
    expect(assistantChanges(saved, {...values, historyRetentionDays: '30'})).toEqual({historyRetentionDays: 30});
    expect(assistantChanges({...saved, chatModel: 'a/b'}, {...values, chatModel: ''})).toEqual({chatModel: null});
  });
});

it('does not rewrite the widget origin or instructions while saving visitor preferences', () => {
  const existing = {...saved, allowedOrigins: ['https://example.com:443'], instructions: 'Be concise. '};
  const values = {...formFromAssistant(existing), showSources: false};
  expect(assistantChanges(existing, values)).toEqual({showSources: false});
});
