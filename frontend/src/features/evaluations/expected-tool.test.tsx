import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {ExpectedTool, ToolSetting} from '@/lib/api/evaluations';
import {ExpectedToolChoice} from './expected-tool';

const create: ToolSetting = {
  key: 'twenty.1.create_person', label: 'Create a person', app: 'Twenty', changes_data: true, choices: ['real', 'works'], mode: 'works', reply: null, reset: false,
  fields: [{name: 'firstName', label: 'First name'}, {name: 'email', label: 'Email'}],
};
const expected: ExpectedTool = {key: create.key, label: create.label, details: {email: 'sara@example.com'}};
const show = (value: ExpectedTool | null, tools?: ToolSetting[]) =>
  renderToStaticMarkup(<ExpectedToolChoice value={value} tools={tools} onChange={() => undefined} />);

describe('ExpectedToolChoice', () => {
  it('asks for no details without a tool', () => {
    expect(show(null, [create])).not.toContain('Details to send');
  });

  it('shows the details of the chosen tool', () => {
    const html = show(expected, [create]);
    expect(html).toMatch(/First name.*value="".*Email.*value="sara@example.com"/s);
    expect(html).not.toContain('No longer available');
  });

  it('keeps a removed tool with its details, which can only be cleared', () => {
    const html = show(expected, []);
    expect(html).toContain('No longer available');
    expect(html).toMatch(/<input[^>]*disabled=""[^>]*value="sara@example.com"/);
  });

  it('says nothing about a saved tool while the tools load', () => {
    expect(show(expected)).not.toContain('No longer available');
  });
});
