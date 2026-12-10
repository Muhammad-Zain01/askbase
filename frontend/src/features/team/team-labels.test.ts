import {describe, expect, it} from 'vitest';
import {canManage} from './team-labels';

describe('canManage', () => {
  it('lets owners manage everyone, admins manage all but owners, and members nobody', () => {
    expect(['owner', 'admin', 'member'].map((target) => canManage('owner', target as never))).toEqual([true, true, true]);
    expect(['owner', 'admin', 'member'].map((target) => canManage('admin', target as never))).toEqual([false, true, true]);
    expect(['owner', 'admin', 'member'].map((target) => canManage('member', target as never))).toEqual([false, false, false]);
  });
});
