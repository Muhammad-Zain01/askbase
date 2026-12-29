import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it} from 'vitest';
import WebsitePageContent from '@/features/sources/website-page-content';
import {PassageResults, type Passage} from './passage-results';

const page: Passage = {filename: '5a316938-ba53.md', source_title: 'AI agents', source_url: 'https://example.com/services/', page: null, score: 0.494, text: '## Explore'};

it('names a website passage by its page, opens the first and closes the rest', () => {
  const html = renderToStaticMarkup(<PassageResults passages={[page, {...page, source_title: null}, {...page, filename: 'guide.pdf', source_title: null, source_url: null, page: 3, score: null}]} />);
  expect(html).toContain('3 passages');
  expect(html).not.toContain('5a316938');
  expect(html).toContain('AI agents');
  expect(html).toContain('example.com/services');
  expect(html).toContain('Score 0.49');
  expect(html).toContain('guide.pdf');
  expect(html).toContain('Page 3');
  expect(html.match(/<details/g)).toHaveLength(3);
  expect(html.match(/<details[^>]*open/g)).toHaveLength(1);
});

it('says so when nothing was found', () => {
  expect(renderToStaticMarkup(<PassageResults passages={[]} />)).toContain('No passages found.');
});

it('formats headings, lists and links, and splits the title of a website card from its text', () => {
  const html = renderToStaticMarkup(<WebsitePageContent compact url="https://example.com/a" markdown={'## Ready\n\n* Free call\n\n[**Voice agents**Answer calls.](/services/voice) and [**bold** link](/b)'} />);
  expect(html).toContain('<h2>Ready</h2>');
  expect(html).toContain('<li>Free call</li>');
  expect(html).toMatch(/<a href="https:\/\/example.com\/services\/voice"[^>]*class="[^"]*block[^"]*"><strong>Voice agents<\/strong>Answer calls/);
  expect(html).toMatch(/<a href="https:\/\/example.com\/b"[^>]*rel="noreferrer"><strong>/);
});
