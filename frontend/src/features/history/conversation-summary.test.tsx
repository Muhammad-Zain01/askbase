import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Exchange} from '@/lib/api';
import {conversationFacts} from './conversation-facts';
import {ConversationSummary} from './conversation-summary';

const role = vi.hoisted(() => ({admin: true}));
vi.mock('@/features/organizations/organization-context', () => ({useIsAdmin: () => role.admin}));

const turn = (change: Partial<Exchange> = {}): Exchange => ({
  id: 'one', conversationId: 'one', channelKind: 'vapi', channelId: 'channel-1', channelName: 'Support line', keyName: 'Phone',
  version: 2, question: 'Hello', answer: 'Hi', status: 'answered', unanswered: false, sources: [], steps: [], feedback: null,
  evaluationQuestionId: null, usedOtherTools: false, followUp: false,
  deliveryFailed: false,
  deliveryReason: null, createdAt: '2026-12-23T17:11:00Z', ...change,
});
const show = (...exchanges: Exchange[]) => renderToStaticMarkup(<MemoryRouter><ConversationSummary exchanges={exchanges} /></MemoryRouter>);
const labels = (html: string) => [...html.matchAll(/<dt[^>]*>([^<]+)/g)].map((match) => match[1]);

beforeEach(() => {role.admin = true;});

describe('conversation summary', () => {
  it('names the channel and its kind, and links admins to it', () => {
    const html = show(turn());
    expect(html).toContain('href="/channels/channel-1"');
    expect(html).toContain('Support line');
    expect(html).toContain(' · Vapi');
    expect(labels(html)).toEqual(['Channel', 'Started', 'Messages', 'Version', 'API key']);
    role.admin = false;
    expect(show(turn())).not.toContain('href=');
  });

  it('keeps the kind of a removed channel without a link', () => {
    const html = show(turn({channelId: null, channelName: null, keyName: null}));
    expect(html).toContain('Vapi (removed)');
    expect(html).not.toContain('href=');
    expect(labels(html)).not.toContain('API key');
  });

  it('adds the last message, unanswered questions and ratings only when there are some', () => {
    const html = show(turn(), turn({id: 'two', version: 3, unanswered: true, feedback: 'down', createdAt: '2026-12-23T17:20:00Z'}), turn({id: 'three', feedback: 'up'}));
    expect(labels(html)).toEqual(['Channel', 'Started', 'Last message', 'Messages', 'Versions', 'API key', 'Unanswered', 'Feedback']);
    expect(html).toContain('2, 3');
    expect(html).toContain('1 helpful, 1 not helpful');
  });

  it('knows when every message has the same version and key', () => {
    expect(conversationFacts([turn(), turn()]).sameOrigin).toBe(true);
    expect(conversationFacts([turn(), turn({version: 3})]).sameOrigin).toBe(false);
    expect(conversationFacts([turn(), turn({keyName: null})]).sameOrigin).toBe(false);
  });
});
