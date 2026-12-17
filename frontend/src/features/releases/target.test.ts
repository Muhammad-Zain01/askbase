import {describe, expect, it} from 'vitest';
import type {Release} from '@/lib/api/releases';
import {DRAFT, releaseTarget, targetLabel, targetOptions} from './target';

const release = (number: number): Release => ({
  number,
  name: null,
  createdAt: '',
  passageCount: 1,
  inUse: false,
  settings: {chatModel: 'a/b', embeddingModel: 'c/d', chunkSize: 1000, chunkOverlap: 150, topK: 5},
});

describe('targets', () => {
  it('names the draft and releases the way the backend does', () => {
    expect(DRAFT).toBe('draft');
    expect(releaseTarget(3)).toBe('r3');
  });

  it('labels them for people', () => {
    expect(targetLabel('draft')).toBe('Draft');
    expect(targetLabel('r12')).toBe('Release 12');
    expect(targetLabel('latest')).toBe('Latest');
  });

  it('shows a custom name without changing the target identifier', () => {
    expect(targetOptions([{...release(2), name: 'Winter guide'}])[1]).toEqual({value: 'r2', label: 'Winter guide (#2)', detail: 'latest'});
  });

  it('offers the draft first and marks the newest release', () => {
    expect(targetOptions([release(2), release(1)])).toEqual([
      {value: 'draft', label: 'Draft', detail: 'working copy'},
      {value: 'r2', label: 'Release 2', detail: 'latest'},
      {value: 'r1', label: 'Release 1'},
    ]);
  });
});
