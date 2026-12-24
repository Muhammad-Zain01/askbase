import {describe, expect, it} from 'vitest';
import type {ChatMessage} from './conversation';
import {conversationFor, conversationsReducer, NEW_CONVERSATION, type Conversations} from './conversation-store';

const question = (id: string, content = 'How long?'): ChatMessage => ({id, role: 'user', content, citations: []});
const answer = (id: string, content = 'Thirty days.'): ChatMessage => ({id, role: 'assistant', content, citations: []});

describe('conversationFor', () => {
  it('shows a saved session as loading until its messages arrive, and the new conversation as empty', () => {
    expect(conversationFor({}, 's-1').status).toBe('loading');
    expect(conversationFor({}, NEW_CONVERSATION)).toMatchObject({status: 'ready', messages: []});
  });
});

describe('conversationsReducer', () => {
  it('restores the requested target per session and keeps fixed and Latest choices separate', () => {
    const message = {...answer('a'), retrieval: {latency_ms: 1, passages: [], target: 'r1', requested_target: 'latest'}};
    let state: Conversations = conversationsReducer({}, {type: 'loaded', key: 's', messages: [message]});
    expect(state.s?.target).toBe('latest');
    state = conversationsReducer(state, {type: 'target-changed', key: 's', target: 'r1'});
    expect(state.s?.target).toBe('r1');
    expect(conversationFor(state, NEW_CONVERSATION).target).toBe('draft');
    expect(state.s?.messages[0]?.retrieval?.requested_target).toBe('latest');
  });

  it('loads saved messages and keeps a draft typed meanwhile', () => {
    let state: Conversations = conversationsReducer({}, {type: 'draft-changed', key: 's-1', draft: 'Hi'});
    state = conversationsReducer(state, {type: 'loaded', key: 's-1', messages: [question('m-1'), answer('m-2')]});
    expect(state['s-1']).toMatchObject({status: 'ready', draft: 'Hi', messages: [{id: 'm-1'}, {id: 'm-2'}]});
  });

  it('records a load failure and can forget it to load again', () => {
    let state = conversationsReducer({}, {type: 'load-failed', key: 's-1', error: 'Conversation session not found.'});
    expect(state['s-1']).toMatchObject({status: 'error', loadError: 'Conversation session not found.'});
    state = conversationsReducer(state, {type: 'forgotten', key: 's-1'});
    expect(conversationFor(state, 's-1').status).toBe('loading');
  });

  it('changes only the answered delete card', () => {
    const card = {status: 'waiting', label: 'Delete a person', app: 'Twenty', record: {name: 'Ann'}, expires_at: 'later'} as const;
    const asking = (id: string): ChatMessage => ({...answer(id), retrieval: {latency_ms: 1, passages: [], confirmation: card}});
    let state = conversationsReducer({}, {type: 'loaded', key: 's', messages: [asking('a'), asking('b')]});
    state = conversationsReducer(state, {type: 'confirmation-changed', key: 's', messageId: 'b', confirmation: {...card, status: 'deleted'}});
    expect(state.s?.messages.map(({retrieval}) => retrieval?.confirmation?.status)).toEqual(['waiting', 'deleted']);
  });

  it('shows the question at once and clears the box while the answer is generated', () => {
    let state = conversationsReducer({}, {type: 'draft-changed', key: 's-1', draft: 'How long?'});
    state = conversationsReducer(state, {type: 'send-started', key: 's-1', message: question('q')});
    expect(state['s-1']).toMatchObject({draft: '', pending: true, sendError: null, messages: [{id: 'q'}]});
  });

  it('adds the answer to a saved session in place', () => {
    let state = conversationsReducer({}, {type: 'loaded', key: 's-1', messages: []});
    state = conversationsReducer(state, {type: 'send-started', key: 's-1', message: question('q')});
    state = conversationsReducer(state, {type: 'send-succeeded', key: 's-1', sessionId: 's-1', answer: answer('a')});
    expect(state['s-1']).toMatchObject({pending: false, messages: [{id: 'q'}, {id: 'a'}]});
  });

  it('moves a new conversation to the session the backend created', () => {
    let state = conversationsReducer({}, {type: 'send-started', key: NEW_CONVERSATION, message: question('q')});
    state = conversationsReducer(state, {type: 'send-succeeded', key: NEW_CONVERSATION, sessionId: 's-9', answer: answer('a')});
    expect(state['s-9']).toMatchObject({status: 'ready', pending: false, messages: [{id: 'q'}, {id: 'a'}]});
    expect(state[NEW_CONVERSATION]).toBeUndefined();
    expect(conversationFor(state, NEW_CONVERSATION).messages).toEqual([]);
  });

  it('puts a failed question back in the box, unless something new was typed', () => {
    let state = conversationsReducer({}, {type: 'send-started', key: 's-1', message: question('q', 'How long?')});
    state = conversationsReducer(state, {type: 'send-failed', key: 's-1', messageId: 'q', error: 'OpenRouter rate limited the request.'});
    expect(state['s-1']).toMatchObject({messages: [], draft: 'How long?', pending: false, sendError: 'OpenRouter rate limited the request.'});

    state = conversationsReducer(state, {type: 'draft-changed', key: 's-1', draft: 'Corrected'});
    expect(state['s-1']?.sendError).toBeNull();

    let typed = conversationsReducer({}, {type: 'send-started', key: 's-1', message: question('q', 'How long?')});
    typed = conversationsReducer(typed, {type: 'draft-changed', key: 's-1', draft: 'Something else'});
    typed = conversationsReducer(typed, {type: 'send-failed', key: 's-1', messageId: 'q', error: 'x'});
    expect(typed['s-1']?.draft).toBe('Something else');
  });

  it('dismisses a send error', () => {
    let state = conversationsReducer({}, {type: 'send-failed', key: 's-1', messageId: 'none', error: 'x'});
    state = conversationsReducer(state, {type: 'send-error-dismissed', key: 's-1'});
    expect(state['s-1']?.sendError).toBeNull();
  });
});
