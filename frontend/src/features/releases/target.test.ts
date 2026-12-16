import {describe, expect, it} from 'vitest';
import type {Release} from '@/lib/api/releases';
import {DRAFT, releaseTarget, targetLabel, targetOptions} from './target';

const release = (number: number, live: boolean): Release => ({
  number,
  name: null,
  createdAt: '',
  passageCount: 1,
  live,
  settings: {chatModel: 'a/b', embeddingModel: 'c/d', chunkSize: 1000, chunkOverlap: 150, searchMode: 'semantic', topK: 5},
});

describe('targets', () => {
  it('names the draft and releases the way the backend does', () => {
    expect(DRAFT).toBe('draft');
    expect(releaseTarget(3)).toBe('r3');
  });

  it('labels them for people', () => {
    expect(targetLabel('draft')).toBe('Draft');
    expect(targetLabel('r12')).toBe('Release 12');
  });

  it('shows a custom name without changing the target identifier', () => {
    expect(targetOptions([{...release(2, true), name: 'Winter guide'}])[1]).toEqual({value: 'r2', label: 'Winter guide (#2)', detail: 'live'});
  });

  it('offers the draft first and marks the live release', () => {
    expect(targetOptions([release(2, true), release(1, false)])).toEqual([
      {value: 'draft', label: 'Draft', detail: 'working copy'},
      {value: 'r2', label: 'Release 2', detail: 'live'},
      {value: 'r1', label: 'Release 1'},
    ]);
  });
});
