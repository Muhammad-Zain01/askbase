import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {Result} from '@/lib/api/evaluations';
import {ResultDetails} from './result-drawer';
import {ResultPassages} from './result-passages';

let admin = true;
vi.mock('@/features/organizations/organization-context', () => ({useIsAdmin: () => admin}));
beforeEach(() => { admin = true; });

const base: Result = {
  question_id: 'q', question: 'How much is the Team plan?', expects: 'answer', good_answer: '$40 per month.', bad_answer: null, expected_tool: null,
  verdict: 'failed', summary: 'Said $45', problems: ['wrong'], gap: {right: ['Billed monthly'], missed: [], wrong: ['$45 instead of $40'], made_up: ['Free trial']},
  tool_check: {problems: [], details: []}, warnings: [], cause: null, cause_passages: [],
  tested: {answer: '$45 per month.', original: null, tools: [], citations: [], passages: [], searched: true},
};
const expected_tool = {key: 'twenty.1.create_person', label: 'Create a person', details: {email: 'sara@example.com'}};
const show = (changes: Partial<Result> = {}) => renderToStaticMarkup(<MemoryRouter><ResultDetails result={{...base, ...changes}} /></MemoryRouter>);

describe('ResultDetails', () => {
  it('shows the gap and leaves out empty lines', () => {
    const html = show();
    expect(html).toMatch(/Did right.*Billed monthly.*Got wrong.*\$45 instead of \$40.*Made up.*Free trial/s);
    expect(html).not.toMatch(/Missed|Wrong tool|How to fix it|Tools used/);
  });

  it('shows both texts when AskBase replaced the reply', () => {
    const html = show({tested: {...base.tested!, answer: 'I could not find it.', original: 'There are 20 spaces.'}});
    expect(html).toMatch(/Customers would see.*I could not find it.*The model wrote.*There are 20 spaces/s);
    expect(html).not.toContain('Agent’s answer');
  });

  it('compares the details of the expected tool and says where to fix it', () => {
    const html = show({expected_tool, problems: ['tool'], tool_check: {problems: ['Email was not sent'], details: [{label: 'Email', expected: 'sara@example.com', sent: null, ok: false}]},
      tested: {...base.tested!, searched: false, tools: [{key: expected_tool.key, label: 'Create a person', mode: 'works', sent: {firstName: 'Sara'}, ok: true, returned: null}]}});
    expect(html).toMatch(/Wrong tool.*Email was not sent.*sara@example.com.*—.*Tools used.*Practice: works.*firstName: Sara/s);
    expect(html).toContain('href="/tools/apps/twenty"');
    expect(html).not.toMatch(/Show sources|documents|Knowledge/);
  });

  it('says why a question was not graded', () => {
    const html = show({verdict: 'not_graded', gap: null, tested: null, problems: [], summary: 'Find people did not work.'});
    expect(html).toContain('Find people did not work.');
    expect(html).not.toContain('Agent’s answer');
  });

  it('says what is wrong with the documents and where to fix it', () => {
    expect(show({cause: 'conflict'})).toMatch(/Your documents disagree\..*href="\/knowledge"/s);
  });

  it('leaves out the button to a page a member cannot open', () => {
    expect(show({cause: 'search'})).toContain('Edit answer settings');
    admin = false;
    expect(show({cause: 'search'})).not.toContain('Edit answer settings');
    expect(show({cause: 'missing'})).toContain('Add knowledge');
    expect(show({expected_tool, problems: ['tool']})).toMatch(/Edit the tool’s instructions\./);
    expect(show({expected_tool, problems: ['tool']})).not.toContain('/tools/apps');
  });

  it('says when the assistant never searched', () => {
    expect(show({cause: 'answer', tested: {...base.tested!, searched: false}})).toContain('It answered without searching your documents.');
  });
});

describe('ResultPassages', () => {
  const passage = (id: number, text: string) => ({id, filename: `${text}.md`, page: null, text});

  it('shows each passage once and says which ones explain the failure', () => {
    const html = renderToStaticMarkup(<ResultPassages
      tested={{citations: [passage(1, 'old')], passages: [passage(1, 'old'), passage(2, 'other')]}}
      behind={[{...passage(1, 'old'), agrees: false}, {...passage(3, 'new'), agrees: true}]} />);
    expect(html).toMatch(/assistant read.*old\.md.*Says something else.*Cited.*other\.md.*it missed.*new\.md.*Says the good answer/s);
    expect(html.match(/old\.md/g)).toHaveLength(1);
  });

  it('names a website page by its title or address, never by its stored file', () => {
    const page = {...passage(1, 'text'), filename: '5a316938.md', source_url: 'https://example.com/pricing'};
    const html = renderToStaticMarkup(<ResultPassages tested={{citations: [], passages: [page, {...page, id: 2, source_title: 'Pricing'}]}} behind={[]} />);
    expect(html).toContain('[1] https://example.com/pricing');
    expect(html).toContain('[2] Pricing');
    expect(html).not.toContain('5a316938');
  });

  it('leaves out what it missed when it missed nothing', () => {
    const html = renderToStaticMarkup(<ResultPassages tested={{citations: [], passages: []}} behind={[]} />);
    expect(html).toContain('The search found nothing.');
    expect(html).not.toContain('it missed');
  });
});
