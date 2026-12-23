import {MAX_DAILY_LIMIT} from '@/lib/api';

/** What callers hear besides the answers, in the order the form shows it. */
export interface VapiMessages {
  greeting: string;
  pausedMessage: string;
  waitingMessage: string;
  troubleMessage: string;
}

export const MESSAGE_KEYS = ['greeting', 'pausedMessage', 'waitingMessage', 'troubleMessage'] as const;

const clean = (text: string) => text.trim().split(/\s+/).join(' ');

/** The server's own rule: a voice reads the text, so it may hold no markup. */
export function messageError(text: string, required: boolean): string {
  if (/[<>]/.test(text)) return 'Write plain words without < or >.';
  return required && !clean(text) ? 'Write what callers hear.' : '';
}

export const sameMessages = (a: VapiMessages, b: VapiMessages) => MESSAGE_KEYS.every((key) => clean(a[key]) === clean(b[key]));

/** Blank means no limit. */
export function parseLimit(text: string): {limit: number | null; error: string} {
  const typed = text.trim();
  if (!typed) return {limit: null, error: ''};
  const limit = /^\d{1,6}$/.test(typed) ? Number(typed) : 0;
  if (limit < 1 || limit > MAX_DAILY_LIMIT) return {limit: null, error: `Enter a whole number from 1 to ${MAX_DAILY_LIMIT.toLocaleString('en-US')}.`};
  return {limit, error: ''};
}
