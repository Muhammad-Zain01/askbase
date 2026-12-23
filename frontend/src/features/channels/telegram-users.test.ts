import {expect, it} from 'vitest';
import {parseTelegramUsers} from './telegram-users';

it('reads usernames and ids, lowercased and without repeats', () => {
  expect(parseTelegramUsers('@Ann_Lee, 5002\n@ann_lee; 5002')).toEqual({users: ['@ann_lee', '5002'], error: ''});
  expect(parseTelegramUsers(' ')).toEqual({users: [], error: ''});
});

it('refuses what Telegram would not recognise and lists that are too long', () => {
  for (const text of ['ann_lee', '@ab', '@1ann', '-100123', '+123456789', 'ann@example.com', '0']) {
    expect(parseTelegramUsers(text).error).toMatch(/usernames such as @ann_lee/);
  }
  expect(parseTelegramUsers(Array.from({length: 51}, (_, n) => String(n + 1)).join(' ')).error).toMatch(/at most 50/);
});
