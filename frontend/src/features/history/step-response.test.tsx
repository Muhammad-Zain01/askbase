import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {Exchange, StepResponse} from '@/lib/api';
import {StepResult} from './step-response';
import {pretty, results} from './step-text';

const step: Exchange['steps'][number] = {
  name: 'api_1', input: {label: 'Create lead', provider: undefined}, status: 'failed', count: undefined, elapsed: 260,
};
const show = (data: StepResponse, status: 'complete' | 'failed' = 'failed') =>
  renderToStaticMarkup(<StepResult step={{...step, status}} data={data} />);

describe('tool call response', () => {
  it('shows what the service said and what the assistant was given after a failure', () => {
    const html = show({response: 'The service refused the request (HTTP 422).', reply: {status: 422, text: '{"error":"Email is taken"}', withheld: null}});
    expect(html).toContain('HTTP 422');
    expect(html).toContain('Email is taken');
    expect(html.indexOf('Service reply')).toBeLessThan(html.indexOf('Given to the assistant'));
    expect(html).toContain('The service refused the request');
  });

  it('says why a reply is missing', () => {
    const reply = {status: 500, text: null};
    expect(show({response: 'Failed', reply: {...reply, withheld: 'role'}})).toContain('Only owners and admins');
    expect(show({response: 'Failed', reply: {...reply, withheld: 'credential'}})).toContain('contained a credential');
    expect(show({response: 'Failed', reply: {status: 500, text: '', withheld: null}})).toContain('empty reply');
    expect(show({response: null, reply: null})).toContain('saved before AskBase kept tool responses');
  });

  it('keeps the cited sources of an answer without a saved response', () => {
    const sources = <span>Trial policy</span>;
    expect(renderToStaticMarkup(<StepResult step={step} data={{response: null, reply: null}} sources={sources} />)).toContain('Trial policy');
    expect(renderToStaticMarkup(<StepResult step={step} data={{response: 'Failed', reply: null}} sources={sources} />)).not.toContain('Trial policy');
  });

  it('lists each result as a closed row under its source, and opens a single one', () => {
    const response = JSON.stringify([{id: 1, source: 'Leads', text: '{"status":"Created"}'}, {id: 2, source: 'policy.md', text: 'Returns take 30 days.'}]);
    const html = show({response, reply: null}, 'complete');
    for (const text of ['Leads', 'Created', 'policy.md', 'Returns take 30 days.']) expect(html).toContain(text);
    expect(html).not.toContain('Service reply');
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).not.toContain('open=""');
    expect(show({response: JSON.stringify([{source: 'Leads', text: 'Created'}]), reply: null}, 'complete')).toContain('open=""');
    expect(show({response: '[]', reply: null}, 'complete')).toContain('No new results.');
  });

  it('leaves text and cut JSON as they are', () => {
    expect(results('Nothing was sent.')).toBeNull();
    expect(results('[{"other":1}]')).toBeNull();
    expect(results('[null]')).toBeNull();
    expect(pretty('{"error":"cut')).toBe('{"error":"cut');
    expect(pretty('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(pretty('42')).toBe('42');
    expect(pretty('{"id":12345678901234567890}')).toBe('{"id":12345678901234567890}');
  });
});
