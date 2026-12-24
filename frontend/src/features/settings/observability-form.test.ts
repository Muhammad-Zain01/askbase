import {expect, it} from 'vitest';
import type {LangfuseConnection} from '@/lib/api/observability';
import {isEdited, keysOf, savedValues, statusOf, validate} from './observability-form';

const saved: LangfuseConnection = {
  baseUrl: 'https://us.cloud.langfuse.com', publicKey: 'pk-lf-one', enabled: true, includeContent: false, projectName: 'Support',
  lastSentAt: null, lastError: null, lastErrorAt: null, updatedAt: '2026-12-23T10:00:00+00:00',
};

it('starts on Langfuse Cloud with message content off', () => {
  expect(savedValues(null)).toMatchObject({hosting: 'cloud', region: 'https://cloud.langfuse.com', enabled: true, includeContent: false});
  expect(isEdited(null, savedValues(null))).toBe(false);
});

it('opens a saved address under the hosting it belongs to and never shows a secret', () => {
  expect(savedValues(saved)).toMatchObject({hosting: 'cloud', region: saved.baseUrl, address: '', secretKey: ''});
  expect(savedValues({...saved, baseUrl: 'https://langfuse.example.com'})).toMatchObject({hosting: 'self', address: 'https://langfuse.example.com'});
});

it('asks for the secret key only when the address or a key changes', () => {
  const values = savedValues(saved);
  expect(validate(saved, {...values, includeContent: true})).toEqual({});
  expect(Object.keys(validate(saved, {...values, publicKey: 'pk-lf-two'}))).toEqual(['secretKey']);
  expect(Object.keys(validate(saved, {...values, region: 'https://cloud.langfuse.com'}))).toEqual(['secretKey']);
  expect(Object.keys(validate(null, savedValues(null)))).toEqual(['publicKey', 'secretKey']);
  expect(validate(saved, {...values, publicKey: 'pk-lf-two', secretKey: 'sk-lf-two'})).toEqual({});
});

it.each(['', 'langfuse.example.com', 'ftp://langfuse.example.com', 'https://langfuse.example.com/project', 'https://me@langfuse.example.com', 'https://langfuse.example.com?a=1'])(
  'refuses %j as a base URL', (address) => {
    expect(validate(null, {...savedValues(null), hosting: 'self', address, publicKey: 'pk', secretKey: 'sk'}).address).toBeTruthy();
  });

it.each(['https://langfuse.example.com', ' https://langfuse.example.com/ ', 'http://127.0.0.1:3000'])('accepts %j as a base URL', (address) => {
  expect(validate(null, {...savedValues(null), hosting: 'self', address, publicKey: 'pk', secretKey: 'sk'})).toEqual({});
});

it('sends the address of the chosen hosting and trims pasted keys', () => {
  const values = {...savedValues(null), address: ' https://langfuse.example.com ', publicKey: ' pk ', secretKey: ' sk\n'};
  expect(keysOf(values)).toEqual({baseUrl: 'https://cloud.langfuse.com', publicKey: 'pk', secretKey: 'sk'});
  expect(keysOf({...values, hosting: 'self'}).baseUrl).toBe('https://langfuse.example.com');
});

it('names the state of the connection', () => {
  expect(statusOf(saved).label).toBe('Connected');
  expect(statusOf({...saved, lastError: 'Refused.'}).label).toBe('Needs attention');
  expect(statusOf({...saved, lastError: 'Refused.', enabled: false}).label).toBe('Off');
});
