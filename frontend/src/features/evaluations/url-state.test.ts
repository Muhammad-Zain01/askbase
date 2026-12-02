import {describe, expect, it} from 'vitest';
import {MAX_ROWS, PAGE_SIZE, parseQuestionFilters, withParams} from './url-state';

describe('parseQuestionFilters', () => {
  it('reads each filter, defaulting to everything', () => {
    expect(parseQuestionFilters(new URLSearchParams('document=d&status=approved&search=refund&rows=200'))).toEqual({documentId: 'd', status: 'approved', search: 'refund', limit: 200});
    expect(parseQuestionFilters(new URLSearchParams(''))).toEqual({documentId: '', status: '', search: '', limit: PAGE_SIZE});
  });

  it('ignores a status that does not exist and a row count that makes no sense', () => {
    expect(parseQuestionFilters(new URLSearchParams('status=maybe')).status).toBe('');
    expect(parseQuestionFilters(new URLSearchParams('rows=abc')).limit).toBe(PAGE_SIZE);
    expect(parseQuestionFilters(new URLSearchParams('rows=-5')).limit).toBe(PAGE_SIZE);
    expect(parseQuestionFilters(new URLSearchParams('rows=9999')).limit).toBe(MAX_ROWS);
  });
});

describe('withParams', () => {
  it('changes some parts, keeps the rest, and removes a part set to empty', () => {
    const next = withParams(new URLSearchParams('document=d&status=approved&question=q1'), {status: '', question: undefined, search: 'x'});
    expect(next.toString()).toBe('document=d&search=x');
  });
});
