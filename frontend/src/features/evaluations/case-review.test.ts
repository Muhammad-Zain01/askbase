import {describe, expect, it} from 'vitest';
import type {Passage} from '@/lib/api/evaluations';
import {approvalProblems, behaviorTemplate, checkEvidence, splitAtQuote} from './case-review';

const passages: Passage[] = [
  {page: 1, chunk: 1, text: 'Invitation links expire after 48 hours. Admins can send again.'},
  {page: 2, chunk: 2, text: 'Returns are accepted within 30 days.'},
];

describe('checkEvidence', () => {
  it('finds a quote in the document and ignores spaces around it', () => {
    const check = checkEvidence({text: '  expire after 48 hours  ', page: null}, passages);
    expect(check.state).toBe('verified');
    expect(check.state === 'verified' && check.passage.chunk).toBe(1);
  });

  it('requires the page to match when one is given, like the backend', () => {
    expect(checkEvidence({text: 'within 30 days', page: 2}, passages).state).toBe('verified');
    expect(checkEvidence({text: 'within 30 days', page: 1}, passages).state).toBe('not-found');
  });

  it('keeps a relevance grade tied to the chosen passage', () => {
    const quote = {text: 'within 30 days', page: 2, chunk: 2, relevance: 2 as const};
    const repeated = [{...passages[1]!, chunk: 3}, ...passages];
    expect(checkEvidence(quote, repeated)).toEqual({state: 'verified', passage: passages[1]});
    expect(checkEvidence(quote, [{...passages[1]!, chunk: 3}]).state).toBe('not-found');
  });

  it('tells an invented quote and an empty one apart', () => {
    expect(checkEvidence({text: 'Refunds take 90 days', page: null}, passages).state).toBe('not-found');
    expect(checkEvidence({text: '   ', page: null}, passages).state).toBe('empty');
  });
});

describe('approvalProblems', () => {
  const question = {question: 'How long?', reference_answer: '48 hours.', kind: 'answer' as const};

  it('lets a question with verified quotes through', () => {
    expect(approvalProblems({...question, evidence: [{text: 'expire after 48 hours', page: null, chunk: 1}]}, passages)).toEqual([]);
  });

  it('asks for quotes, and names quotes that are missing or empty', () => {
    expect(approvalProblems({...question, evidence: []}, passages)).toEqual(['Add at least one supporting quote from the document.']);
    const mixed = approvalProblems({...question, evidence: [{text: 'invented', page: null, chunk: null}, {text: '', page: null, chunk: null}]}, passages);
    expect(mixed).toEqual(['A supporting quote is empty.', 'A supporting quote is not in the document.']);
  });

  it('does not ask behavior tests for evidence', () => {
    expect(approvalProblems({question: 'Hi', reference_answer: 'A greeting.', kind: 'greeting', evidence: []}, passages)).toEqual([]);
    expect(approvalProblems({question: 'Hi', reference_answer: ' ', kind: 'greeting', evidence: []}, passages)).toEqual(['Describe the expected behavior.']);
  });

  it('asks for the question and the expected answer first', () => {
    expect(approvalProblems({question: ' ', reference_answer: '', kind: 'answer', evidence: []}, passages)).toEqual([
      'Write the question.',
      'Write the expected answer.',
      'Add at least one supporting quote from the document.',
    ]);
  });
});

describe('behaviorTemplate', () => {
  it('offers an example for an untouched behavior test, and never overwrites what was written', () => {
    expect(behaviorTemplate('greeting', {question: '', reference_answer: ''})?.question).toMatch(/Hi there/);
    expect(behaviorTemplate('unanswerable', {question: ' ', reference_answer: ''})?.reference_answer).toMatch(/do not contain enough information/);
    expect(behaviorTemplate('greeting', {question: 'My own', reference_answer: ''})).toBeNull();
    expect(behaviorTemplate('answer', {question: '', reference_answer: ''})).toBeNull();
  });
});

describe('splitAtQuote', () => {
  it('splits a passage around the quote for highlighting', () => {
    expect(splitAtQuote('Links expire after 48 hours. Admins resend.', 'after 48 hours')).toEqual({before: 'Links expire ', match: 'after 48 hours', after: '. Admins resend.'});
  });

  it('keeps the whole passage when the quote is not inside', () => {
    expect(splitAtQuote('Some text', 'missing')).toEqual({before: 'Some text', match: '', after: ''});
  });
});
