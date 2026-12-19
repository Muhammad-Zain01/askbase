import {describe, expect, it} from 'vitest';
import {draftProblems, suggestedQuestions, nextStep, parseCount, previousStep, stepProblems, type GenerationDraft} from './wizard';

const draft: GenerationDraft = {documentId: 'doc', count: '5', model: 'openai/gpt-6-luna'};

describe('stepProblems', () => {
  it('asks for a document first', () => {
    expect(stepProblems('document', {...draft, documentId: ''})).toHaveLength(1);
    expect(stepProblems('document', draft)).toEqual([]);
  });

  it('keeps the question count between 1 and 50 and needs a provider/model', () => {
    expect(stepProblems('questions', draft)).toEqual([]);
    for (const count of ['0', '51', '', 'abc', '2.5', '-1']) expect(stepProblems('questions', {...draft, count})).toHaveLength(1);
    expect(stepProblems('questions', {...draft, count: '50'})).toEqual([]);
    expect(stepProblems('questions', {...draft, model: 'gpt-6'})).toHaveLength(1);
    expect(stepProblems('questions', {...draft, model: ''})).toHaveLength(1);
  });

  it('has nothing to check on the review step', () => {
    expect(stepProblems('review', {documentId: '', count: '', model: ''})).toEqual([]);
  });
});

describe('draftProblems and step order', () => {
  it('collects the problems of every earlier step', () => {
    expect(draftProblems({documentId: '', count: '0', model: ''})).toHaveLength(3);
    expect(draftProblems(draft)).toEqual([]);
  });

  it('moves forward and back through the three steps', () => {
    expect([nextStep('document'), nextStep('questions')]).toEqual(['questions', 'review']);
    expect([previousStep('review'), previousStep('questions'), previousStep('document')]).toEqual(['questions', 'document', 'document']);
  });

  it('reads a whole number, and nothing else', () => {
    expect(parseCount(' 12 ')).toBe(12);
    expect(parseCount('1e3')).toBeNull();
  });
});

it('scales the initial request to the searchable text and respects the preferred count', () => {
  expect(suggestedQuestions(1, 25)).toBe(1);
  expect(suggestedQuestions(8, 25)).toBe(8);
  expect(suggestedQuestions(200, 5)).toBe(5);
  expect(suggestedQuestions(0, 25)).toBe(1);
});
