import {describe, expect, it} from 'vitest';
import {answerMessage, HISTORY_LIMIT, historyFor, userMessage} from './visitor-conversation';

describe('historyFor', () => {
  it('sends the latest messages in order, without their citations', () => {
    const messages = Array.from({length: HISTORY_LIMIT + 3}, (_, n) => (n % 2 ? answerMessage({id: `a${n}`, answer: `answer ${n}`, status: 'answered', citations: [], release: 1}) : userMessage(`u${n}`, `question ${n}`)));
    const history = historyFor(messages);
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0]).toEqual({role: 'assistant', content: 'answer 3'});
    expect(history.at(-1)).toEqual({role: 'user', content: 'question 10'});
  });

  it('cuts very long messages to what the backend accepts', () => {
    expect(historyFor([userMessage('u', 'x'.repeat(5000))])[0]?.content).toHaveLength(4000);
  });
});
