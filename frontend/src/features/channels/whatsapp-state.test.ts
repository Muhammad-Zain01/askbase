import {expect, it} from 'vitest';
import {checklist, EMPTY_WHATSAPP, whatsAppReady} from './whatsapp-state';

const marks = (registered: boolean, webhookState: Parameters<typeof checklist>[0]['webhookState']) => checklist({provider: 'meta', registered, webhookState}).map((item) => item.mark);

it('marks only what has really happened', () => {
  expect(marks(false, 'waiting')).toEqual(['waiting', 'waiting', 'waiting']);
  expect(marks(true, 'verified')).toEqual(['done', 'done', 'waiting']);
  expect(marks(true, 'receiving')).toEqual(['done', 'done', 'done']);
  expect(marks(true, 'moved')).toEqual(['done', 'failed', 'failed']);
});

it('says the app secret is wrong instead of that nothing arrived', () => {
  const last = checklist({provider: 'meta', registered: true, webhookState: 'refused'}).at(-1);
  expect(last?.mark).toBe('failed');
  expect(last?.detail).toMatch(/app secret does not match/);
});

it('asks for every key and a way to reach a person before connecting', () => {
  const ready = {...EMPTY_WHATSAPP, phoneNumberId: '1', accountId: '2', token: 't', secret: 's', contact: 'help@example.com'};
  expect(whatsAppReady('meta', ready)).toBe(true);
  for (const key of ['phoneNumberId', 'accountId', 'token', 'secret', 'contact'] as const) expect(whatsAppReady('meta', {...ready, [key]: ' '})).toBe(false);
});

it('asks Twilio for a real number and never for a PIN', () => {
  const ready = {...EMPTY_WHATSAPP, accountSid: 'AC1', authToken: 't', number: '+1 415 523 8886', contact: 'help@example.com'};
  expect(whatsAppReady('twilio', ready)).toBe(true);
  expect(whatsAppReady('twilio', {...ready, number: '4155238886'})).toBe(false);
  expect(whatsAppReady('meta', ready)).toBe(false);
  const items = checklist({provider: 'twilio', registered: true, webhookState: 'refused'});
  expect(items.map((item) => item.label)).toEqual(['Address saved in Twilio', 'First message received']);
  expect(items[1]?.detail).toMatch(/ASKBASE_PUBLIC_URL/);
});
