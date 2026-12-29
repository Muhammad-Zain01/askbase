import {describe, expect, it} from 'vitest';
import type {QuestionValues} from './question-fields';
import {canApprove, expectedToolBody, parseCount, questionBody, withDraft} from './question-values';

const sources = [{filename: 'policy.md', page: 2, quote: '30 days'}];
const values = (changes: Partial<QuestionValues>): QuestionValues => ({question: 'Q?', expects: 'answer', good_answer: 'A.', sources, ...changes});

describe('questionBody', () => {
  it('trims, and keeps an answer and its sources only when one is expected', () => {
    expect(questionBody(values({question: ' Q? ', good_answer: ' A. '}))).toEqual({question: 'Q?', expects: 'answer', good_answer: 'A.', sources});
    expect(questionBody(values({good_answer: ' '})).good_answer).toBeNull();
    expect(questionBody(values({expects: 'not_covered'}))).toEqual({question: 'Q?', expects: 'not_covered', good_answer: null, sources: []});
  });
});

describe('expectedToolBody', () => {
  it('sends only the filled details, and never the name of the tool', () => {
    expect(expectedToolBody({key: 'k', label: 'Create a person', details: {email: ' sara@example.com ', firstName: ' '}})).toEqual({
      key: 'k', details: {email: 'sara@example.com'}});
    expect(expectedToolBody(null)).toBeNull();
  });
});

describe('withDraft', () => {
  it('never replaces what a person changed while the answer was being written', () => {
    const empty = values({good_answer: '', sources: []});
    expect(withDraft(empty, 'Q?', 'Drafted.', sources)).toEqual({...empty, good_answer: 'Drafted.', sources});
    const edited = {...empty, question: 'Another?'};
    expect(withDraft(edited, 'Q?', 'Drafted.', sources)).toBe(edited);
    const typed = {...empty, good_answer: 'Mine.'};
    expect(withDraft(typed, 'Q?', 'Drafted.', sources)).toBe(typed);
  });
});

describe('canApprove', () => {
  it('needs a question, and a good answer when one is expected', () => {
    expect(canApprove(values({}))).toBe(true);
    expect(canApprove(values({good_answer: ' '}))).toBe(false);
    expect(canApprove(values({expects: 'not_covered', good_answer: ''}))).toBe(true);
    expect(canApprove(values({question: ' ', expects: 'not_covered'}))).toBe(false);
  });
});

describe('parseCount', () => {
  it('takes whole numbers from 1 to 50', () => {
    expect(['1', '50', '0', '51', '2.5', '', 'x'].map(parseCount)).toEqual([1, 50, null, null, null, null, null]);
  });
});
