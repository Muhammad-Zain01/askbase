import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import {CitationSchema} from '@/lib/api/conversations';
import {RetrievalPassages} from './retrieval-inspector';
import {sourceDetail} from './source-detail';

it('parses and displays tool evidence without classifying it as a document or web page', () => {
  const citation = CitationSchema.parse({
    id: 1, kind: 'tool', filename: 'Ticket 42', text: 'Open', page: null, chunk: 1, score: null,
  });
  expect(sourceDetail(citation)).toBe('Tool result');
  const retrieval = {latency_ms: 10, passages: [{...citation, rank: 1, sent_to_model: true}]};
  const html = renderToStaticMarkup(<RetrievalPassages retrieval={retrieval} citations={[citation]} />);
  expect(html).toContain('Ticket 42');
  expect(html).toContain('Tool result');
  expect(html).toContain('Cited in answer');
  expect(html).not.toMatch(/Web|Chunk 1/);
});
