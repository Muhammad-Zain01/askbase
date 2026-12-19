import {expect, it} from 'vitest';
import {parseSenders} from './senders';

it('splits on commas, spaces and lines, lowercases, and drops repeats and blanks', () => {
  expect(parseSenders('Ann@Example.com, bob@example.com\nann@example.com ;  @Example.org')).toEqual({
    users: ['ann@example.com', 'bob@example.com', '@example.org'], error: '',
  });
  expect(parseSenders('')).toEqual({users: [], error: ''});
});

it('refuses text that is not an address or a domain, and lists that are too long', () => {
  for (const bad of ['ann', 'ann@', 'ann@example', '@example', 'example.com', 'a b@example.com', 'U01ALLOWED', '<ann@example.com>']) {
    expect(parseSenders(`ann@example.com, ${bad}`).error, bad).toMatch(/email addresses/);
  }
  expect(parseSenders(Array.from({length: 51}, (_, n) => `person${n}@example.com`).join(' ')).error).toMatch(/at most 50/);
});
