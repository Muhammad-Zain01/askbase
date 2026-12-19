import {describe, expect, it} from 'vitest';
import {DRAFT, versionTarget, targetLabel, targetOptions} from './target';
import {version} from './version-fixtures';

describe('targets', () => {
  it('names the draft and versions the way the backend does', () => {
    expect(DRAFT).toBe('draft');
    expect(versionTarget(3)).toBe('v3');
  });

  it('labels them for people', () => {
    expect(targetLabel('draft')).toBe('Draft');
    expect(targetLabel('v12')).toBe('Version 12');
    expect(targetLabel('latest')).toBe('Latest');
  });

  it('shows a custom name without changing the target identifier', () => {
    expect(targetOptions([version(2, {name: 'Winter guide'})])[1]).toEqual({value: 'v2', label: 'Winter guide (#2)', detail: 'latest'});
  });

  it('offers the draft first and marks the newest version', () => {
    expect(targetOptions([version(2), version(1)])).toEqual([
      {value: 'draft', label: 'Draft', detail: 'working copy'},
      {value: 'v2', label: 'Version 2 (#2)', detail: 'latest'},
      {value: 'v1', label: 'Version 1 (#1)'},
    ]);
  });
});
