import {expect, it} from 'vitest';
import {messageError, parseLimit, sameMessages} from './vapi-messages';

const saved = {greeting: 'Hi', pausedMessage: 'Closed.', waitingMessage: '', troubleMessage: 'Sorry.'};

it('refuses markup and an empty required message', () => {
  expect(messageError('Wait <break/>', true)).toMatch('plain words');
  expect(messageError('  ', true)).toMatch('Write what callers hear');
  expect(messageError('', false)).toBe('');
  expect(messageError('One moment.', true)).toBe('');
});

it('compares messages as the server saves them, with spaces collapsed', () => {
  expect(sameMessages({...saved, pausedMessage: ' Closed. '}, saved)).toBe(true);
  expect(sameMessages({...saved, waitingMessage: 'One moment.'}, saved)).toBe(false);
});

it.each([['', null], [' 25 ', 25], ['100000', 100000]])('reads the limit %j', (text, limit) => {
  expect(parseLimit(text)).toEqual({limit, error: ''});
});

it.each(['0', '-1', '1.5', '100001', 'ten', '1,000'])('refuses the limit %j', (text) => {
  expect(parseLimit(text).error).toMatch('whole number');
});
