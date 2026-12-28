import {describe, expect, it} from 'vitest';
import {parseQuestionFilters, withParams} from './url-state';

describe('parseQuestionFilters', () => {
  it('reads each filter, defaulting to everything', () => {
    expect(parseQuestionFilters(new URLSearchParams('status=approved&search=refund'))).toEqual({status: 'approved', search: 'refund'});
    expect(parseQuestionFilters(new URLSearchParams(''))).toEqual({status: '', search: ''});
  });

  it('ignores a status that does not exist', () => {
    expect(parseQuestionFilters(new URLSearchParams('status=rejected')).status).toBe('');
  });
});

describe('withParams', () => {
  it('changes some parts, keeps the rest, and removes a part set to empty', () => {
    const next = withParams(new URLSearchParams('status=approved&question=q1&view=x'), {status: '', question: undefined, search: 'x'});
    expect(next.toString()).toBe('view=x&search=x');
  });
});
