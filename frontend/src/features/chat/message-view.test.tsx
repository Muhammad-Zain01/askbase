import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {Confirmation} from '@/lib/api';
import {TooltipProvider} from '@/ui/tooltip';
import {MessageView} from './message-view';

it('lists the sources of an answer without citation numbers', () => {
  const citation = {id: 3, filename: 'policy.md', source_title: 'Returns policy', page: null, chunk: 1, text: 'Returns', score: 0.5};
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <MessageView message={{id: 'a', role: 'assistant', content: 'Returns take **30 days**. [3]', citations: [citation]}} onOpenCitation={() => {}} />
    </TooltipProvider>,
  );
  expect(html).toContain('<strong>30 days</strong>.</p>');
  expect(html).toContain('Returns policy');
  expect(html).not.toMatch(/\[3\]|>3</);
});

describe('a delete the assistant asked for', () => {
  const view = (status: Confirmation['status'], withCard = true) => renderToStaticMarkup(
    <TooltipProvider>
      <MessageView onOpenCitation={() => {}} onConfirm={withCard ? async () => {} : undefined} message={{id: 'a', role: 'assistant', content: 'Check the card.', citations: [],
        retrieval: {latency_ms: 1, passages: [], confirmation: {status, label: 'Delete a person', app: 'Twenty', record: {name: 'Ann <b>', email: 'ann@example.com'}, expires_at: 'later'}}}} />
    </TooltipProvider>,
  );

  it('shows the record with Delete and Cancel until it is answered', () => {
    const html = view('waiting');
    expect(html).toContain('ann@example.com');
    expect(html).toContain('Ann &lt;b&gt;');
    expect(html).toMatch(/>Delete<\/button>.*>Cancel<\/button>/);
    expect(view('waiting', false)).not.toContain('Delete a person');
  });

  it.each([
    ['deleted', 'You can restore it'], ['cancelled', 'Nothing was deleted'], ['expired', 'Ask again'], ['failed', 'Nothing was deleted'],
    ['unconfirmed', 'Check the record there'], ['deleting', 'Check the record there'],
  ] as const)('explains a card that is %s and offers no button', (status, text) => {
    expect(view(status)).toContain(text);
    expect(view(status)).not.toContain('>Delete</button>');
  });
});
