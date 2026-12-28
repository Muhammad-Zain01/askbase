import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {Exchange} from '@/lib/api';
import {ExchangeDetails} from './exchange-details';

const exchange: Exchange = {
  id: 'exchange-1',
  conversationId: 'conversation-1',
  channelKind: 'web',
  channelId: 'channel-1',
  channelName: 'Web chat', keyName: null,
  question: 'How long is the trial?',
  answer: 'The trial lasts **30 days**. [1][3][4]\n\nIt began in [2024]. What are you building?',
  version: 2,
  status: 'answered',
  unanswered: false,
  sources: [{document_id: 'doc-1', filename: 'policy.md', source_title: 'Trial policy', source_url: null, page: null, chunk: 1}],
  steps: [],
  feedback: 'down',
  evaluationQuestionId: null, usedOtherTools: false, followUp: false,
  deliveryFailed: false,
  deliveryReason: null,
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
    expect(messages[1]).not.toMatch(/\[[134]\]/);
    expect(messages[1]).toContain('It began in [2024].');
    expect(messages[1]).not.toContain('Tool calls');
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

  it('says when a reply may not have arrived, and why only to those who may know', () => {
    const show = (changes: Partial<Exchange>) => renderToStaticMarkup(<ExchangeDetails exchange={{...exchange, ...changes}} onPromoted={() => {}} />);
    expect(show({})).not.toContain('Delivery problem');
    const admin = show({deliveryFailed: true, deliveryReason: 'WhatsApp could not deliver this reply to the person.'});
    expect(admin).toContain('Delivery problem');
    expect(admin).toContain('could not deliver');
    expect(show({deliveryFailed: true})).toContain('An owner or admin can see why.');
  });

  it('leaves out the version and key when the page already shows them', () => {
    const shown = {...exchange, keyName: 'Phone'};
    expect(renderToStaticMarkup(<ExchangeDetails exchange={shown} onPromoted={() => {}} />)).toContain(' · Version 2 · Key “Phone”');
    const html = renderToStaticMarkup(<ExchangeDetails exchange={shown} showOrigin={false} onPromoted={() => {}} />);
    expect(html).not.toContain('Version 2');
    expect(html).not.toContain('Phone');
  });

  it('lists only the tool calls, in order, and leaves their sources to the drawer', () => {
    const source = exchange.sources[0]!;
    const input = {label: undefined, provider: undefined};
    const html = renderToStaticMarkup(<ExchangeDetails onPromoted={() => {}} exchange={{
      ...exchange,
      steps: [
        {name: 'retrieve_knowledge', input, status: 'complete', count: 6, elapsed: 120},
        {name: 'api_1', input: {label: 'Create lead', provider: 'Create lead'}, status: 'failed', count: undefined, elapsed: 80},
      ],
      sources: [{...source, source_title: 'Terms', step: 0}, {...source, source_title: 'Unplaced'}, {...source, source_title: 'Pricing', step: 0}],
    }} />);
    const order = ['Search knowledge · complete', '6 results', 'Create lead · failed', '30 days', 'Unplaced'];
    const found = order.map((text) => html.indexOf(text));
    expect(found).toEqual([...found].sort((a, b) => a - b));
    expect(found).not.toContain(-1);
    expect(html).not.toContain('Create lead · Create lead');
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(4);
    expect(html).not.toContain('Terms');
    expect(html).not.toContain('Pricing');
  });

  it('keeps every source when the calls are hidden', () => {
    const html = renderToStaticMarkup(<ExchangeDetails onPromoted={() => {}} exchange={{...exchange, sources: [{...exchange.sources[0]!, step: 0}]}} />);
    expect(html).toContain('Trial policy');
    expect(html).not.toContain('Tool calls');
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
