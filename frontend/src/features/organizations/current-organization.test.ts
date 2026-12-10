import {describe, expect, it} from 'vitest';
import type {Organization} from '@/lib/api';
import {chooseOrganization} from './current-organization';

const org = (id: string): Organization => ({id, name: id, role: 'owner', createdAt: '', updatedAt: ''});

describe('chooseOrganization', () => {
  const organizations = [org('a'), org('b')];

  it('opens the remembered organization', () => {
    expect(chooseOrganization(organizations, 'b')?.id).toBe('b');
  });

  it('falls back to the first when the remembered one is gone or unknown', () => {
    expect(chooseOrganization(organizations, 'deleted')?.id).toBe('a');
    expect(chooseOrganization(organizations, null)?.id).toBe('a');
  });

  it('is null when there are no organizations', () => {
    expect(chooseOrganization([], 'a')).toBeNull();
  });
});
