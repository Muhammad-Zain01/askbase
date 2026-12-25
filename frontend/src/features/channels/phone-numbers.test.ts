import {expect, it} from 'vitest';
import {contactError, parsePhones} from './phone-numbers';

it('reads phone numbers however they are written, without repeats', () => {
  expect(parsePhones('+1 (555) 123-4567, +15551234567\n+44 7700 900123')).toEqual({users: ['+15551234567', '+447700900123'], error: ''});
  expect(parsePhones(' ')).toEqual({users: [], error: ''});
});

it('refuses numbers without a country code and lists that are too long', () => {
  for (const text of ['5551234567', '+0123456789', '+12345', 'ann', '+1555123456789012']) {
    expect(parsePhones(text).error).toMatch(/country code/);
  }
  expect(parsePhones(Array.from({length: 51}, (_, n) => `+1555123${1000 + n}`).join(',')).error).toMatch(/at most 50/);
});

it('takes an email, a phone number or an HTTPS page as the way to reach a person', () => {
  for (const text of ['help@example.com', '+1 555 123 4567', 'https://example.com/contact']) expect(contactError(text)).toBe('');
  for (const text of ['call us', '@example.com', 'http://example.com', 'https://user@example.com', '5551234']) expect(contactError(text)).toMatch(/email address/);
  expect(contactError(' ')).toMatch(/how people can reach/);
  expect(contactError('+1 555 123 4567', '+15551234567')).toMatch(/different way/);
});
