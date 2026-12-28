import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import type {Exchange} from '@/lib/api';
import {PromoteForm} from './promote-form';

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'org-1'}));

const exchange: Exchange = {
  id: 'exchange-1', conversationId: 'conversation-1', channelKind: 'web', channelId: 'channel-1', channelName: 'Web chat', keyName: null,
  version: 2, question: 'And in Spain?', answer: 'It takes 3 days. [1]', status: 'answered', unanswered: false, sources: [], steps: [],
  feedback: null, evaluationQuestionId: null, usedOtherTools: false, followUp: false, deliveryFailed: false, deliveryReason: null,
  createdAt: '2026-12-11T09:35:00Z',
};
const show = (changes: Partial<Exchange> = {}) =>
  renderToStaticMarkup(<MemoryRouter><PromoteForm exchange={{...exchange, ...changes}} onDone={() => {}} /></MemoryRouter>);

describe('Use as a test', () => {
  it('shows the answer to rate and asks for no other answer before that', () => {
    const html = show();
    expect(html).toContain('It takes 3 days.</p>');
    expect(html).toContain('Was this a good answer?');
    expect(html).not.toContain('aria-checked="true"');
    expect(html).not.toContain('Draft from documents');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Add question/);
  });

  it('says what the test will miss only when it will', () => {
    expect(show()).not.toMatch(/follow-up|other tools/);
    expect(show({followUp: true})).toContain('makes sense by itself');
    expect(show({usedOtherTools: true})).toContain('The test uses your documents only.');
  });

  it('leads to the question once it is added', () => {
    expect(show({evaluationQuestionId: 'q1'})).toContain('/evaluations/questions?question=q1');
  });
});
