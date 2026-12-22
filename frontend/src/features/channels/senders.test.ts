import {expect, it} from 'vitest';
import {parseAddresses, parseSenders} from './senders';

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

it('reads the addresses to answer as full addresses only', () => {
  expect(parseAddresses(' Hi@Example.com, sales@example.com hi@example.com')).toEqual({users: ['hi@example.com', 'sales@example.com'], error: ''});
  expect(parseAddresses('')).toEqual({users: [], error: ''});
  for (const bad of ['@example.com', 'hi', 'hi@example']) expect(parseAddresses(bad).error, bad).toMatch(/full email addresses/);
  expect(parseAddresses(Array.from({length: 21}, (_, n) => `a${n}@example.com`).join(' ')).error).toMatch(/at most 20/);
});
