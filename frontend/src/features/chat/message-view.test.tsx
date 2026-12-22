import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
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
