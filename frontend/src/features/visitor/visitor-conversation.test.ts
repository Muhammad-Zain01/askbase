import {expect, it} from 'vitest';
import {answerMessage} from './visitor-conversation';

it('keeps the answer ID for the next follow-up', () => {
  expect(answerMessage({id: 'exchange', answer: 'Hello', status: 'conversation', citations: [], version: 1}).id).toEqual('exchange');
});
