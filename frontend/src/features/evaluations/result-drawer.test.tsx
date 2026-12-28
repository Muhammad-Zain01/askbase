import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Cause} from '@/lib/api/evaluations';
import {LikelyCause} from './likely-cause';
import {ResultPassages} from './result-passages';

let admin = true;
vi.mock('@/features/organizations/organization-context', () => ({useIsAdmin: () => admin}));
beforeEach(() => { admin = true; });

const show = (cause: Cause, searched = true) => renderToStaticMarkup(<MemoryRouter><LikelyCause cause={cause} searched={searched} /></MemoryRouter>);

describe('LikelyCause', () => {
  it('says what is wrong and where to fix it', () => {
    expect(show('conflict')).toContain('Your documents disagree.');
    expect(show('conflict')).toContain('href="/knowledge"');
  });

  it('leaves out the button to a page a member cannot open', () => {
    expect(show('search')).toContain('Edit answer settings');
    admin = false;
    expect(show('search')).not.toContain('Edit answer settings');
    expect(show('missing')).toContain('Add knowledge');
  });

  it('says when the assistant never searched', () => {
    expect(show('answer', false)).toContain('It answered without searching your documents.');
  });
});

describe('ResultPassages', () => {
  const passage = (id: number, text: string) => ({id, filename: `${text}.md`, page: null, text});

  it('shows each passage once and says which ones explain the failure', () => {
    const html = renderToStaticMarkup(<ResultPassages
      tested={{answer: '14 days', searched: true, citations: [passage(1, 'old')], passages: [passage(1, 'old'), passage(2, 'other')]}}
      behind={[{...passage(1, 'old'), agrees: false}, {...passage(3, 'new'), agrees: true}]} />);
    expect(html).toMatch(/assistant read.*old\.md.*Says something else.*Cited.*other\.md.*it missed.*new\.md.*Says the good answer/s);
    expect(html.match(/old\.md/g)).toHaveLength(1);
  });

  it('names a website page by its title or address, never by its stored file', () => {
    const page = {...passage(1, 'text'), filename: '5a316938.md', source_url: 'https://example.com/pricing'};
    const html = renderToStaticMarkup(<ResultPassages tested={{answer: 'Yes', searched: true, citations: [], passages: [page, {...page, id: 2, source_title: 'Pricing'}]}} behind={[]} />);
    expect(html).toContain('[1] https://example.com/pricing');
    expect(html).toContain('[2] Pricing');
    expect(html).not.toContain('5a316938');
  });

  it('leaves out what it missed when it missed nothing', () => {
    const html = renderToStaticMarkup(<ResultPassages tested={{answer: 'Yes', searched: true, citations: [], passages: []}} behind={[]} />);
    expect(html).toContain('The search found nothing.');
    expect(html).not.toContain('it missed');
  });
});
