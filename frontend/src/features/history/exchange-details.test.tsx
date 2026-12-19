import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {Exchange} from '@/lib/api';
import {ExchangeDetails} from './exchange-details';

const exchange: Exchange = {
  id: 'exchange-1',
  conversationId: 'conversation-1',
  channelKind: 'web',
  channelId: 'channel-1',
  channelName: 'Web chat',
  question: 'How long is the trial?',
  answer: 'The trial lasts **30 days**. [1][3][4]',
  version: 2,
  status: 'answered',
  unanswered: false,
  sources: [{document_id: 'doc-1', filename: 'policy.md', source_title: 'Trial policy', source_url: null, page: null, chunk: 1}],
  feedback: 'down',
  promotedCaseId: null,
  createdAt: '2026-12-11T09:35:00Z',
};

describe('visitor transcript exchange', () => {
  it('shows the visitor first and keeps answer formatting and review details with the assistant', () => {
    const html = renderToStaticMarkup(<ExchangeDetails exchange={exchange} onPromoted={() => {}} />);
    const messages = html.split('</article>');

    expect(messages[0]).toContain('aria-label="Visitor message"');
    expect(messages[0]).toContain(exchange.question);
    expect(messages[1]).toContain('aria-label="Assistant message"');
    expect(messages[1]).toContain('<strong>30 days</strong>.</p>');
    expect(messages[1]).not.toContain('[1][3][4]');
    expect(messages[1]).toContain('aria-haspopup="dialog"');
    expect(messages[1]).toContain('Trial policy');
    expect(messages[1]).toContain('Chunk 1');
    expect(messages[1]).toContain('Version 2');
    expect(messages[1]).toContain('Answered');
    expect(messages[1]).toContain('Not helpful');
    expect(messages[1]).toContain('Use as a test');
    expect(messages[1]).not.toContain('aria-haspopup="menu"');
    expect(html).not.toContain('Reference answer');
  });

  it('labels external evidence without inventing passage numbers', () => {
    const external = {document_id: null, filename: 'Result', source_title: null, source_url: null, page: null, chunk: 0};
    const sources: Exchange['sources'] = [
      {...external, kind: 'tool', source_title: 'Order status'},
      {...external, kind: 'web', source_url: 'https://docs.example.org/returns'},
    ];
    const html = renderToStaticMarkup(<ExchangeDetails exchange={{...exchange, sources}} onPromoted={() => {}} />);
    expect(html).toContain('Tool result');
    expect(html).toContain('docs.example.org/returns');
    expect(html).not.toContain('Chunk');
  });

  it('shows a status in the assistant bubble while the visitor waits', () => {
    const html = renderToStaticMarkup(
      <ExchangeDetails exchange={{...exchange, answer: '', sources: [], feedback: null, status: 'pending'}} onPromoted={() => {}} />,
    );

    expect(html).toContain(exchange.question);
    expect(html).toContain('role="status"');
    expect(html).toContain('Waiting for the assistant’s answer…');
    expect(html).toContain('Responding');
    expect(html).not.toContain('Use as a test');
  });
});
