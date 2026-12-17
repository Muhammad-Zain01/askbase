import {expect, it} from 'vitest';
import {parseUsers, sameUsers} from './slack-users';

it('splits on commas, spaces and lines and drops repeats and blanks', () => {
  expect(parseUsers('U01ALLOWED, U02ALLOWED\nU01ALLOWED  ,')).toEqual({users: ['U01ALLOWED', 'U02ALLOWED'], error: ''});
  expect(parseUsers('')).toEqual({users: [], error: ''});
});

it('refuses text that is not a member id and lists that is too long', () => {
  expect(parseUsers('U01ALLOWED, bob').error).toMatch(/member ids/);
  expect(parseUsers('#general').error).toMatch(/member ids/);
  expect(parseUsers(Array.from({length: 51}, (_, n) => `U${String(n).padStart(8, '0')}`).join(' ')).error).toMatch(/at most 50/);
});

it('compares lists in order', () => {
  expect(sameUsers(['U1'], ['U1'])).toBe(true);
  expect(sameUsers(['U1', 'U2'], ['U2', 'U1'])).toBe(false);
});
