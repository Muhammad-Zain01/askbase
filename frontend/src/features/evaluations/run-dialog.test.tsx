import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {ToolSetting} from '@/lib/api/evaluations';
import {paidFor} from './labels';
import {RealTools} from './run-dialog';

const tool = (changes: Partial<ToolSetting>): ToolSetting => ({
  key: 'twenty.1.create_person', label: 'Create a person', app: 'Twenty', changes_data: true, choices: ['real', 'works', 'fails', 'reply'], mode: 'real', reply: null, reset: false, fields: [], ...changes,
});
const show = (...tools: ToolSetting[]) => renderToStaticMarkup(<RealTools tools={tools} />);

describe('RealTools', () => {
  it('names every tool that will change real data', () => {
    expect(show(tool({}))).toContain('<strong>Create a person</strong> is on Real. This run changes real data.');
    expect(show(tool({}), tool({label: 'Update a company'}))).toContain('<strong>Create a person and Update a company</strong> are on Real.');
  });

  it('says nothing about Practice or a tool that only reads', () => {
    expect(show(tool({mode: 'works'}), tool({changes_data: false}))).toBe('');
  });
});

describe('paidFor', () => {
  it('counts web tools only while they are on Real', () => {
    const search = tool({key: 'web.search_web', changes_data: false});
    expect(paidFor([search])).toBe('Model calls and web tools are paid.');
    expect(paidFor([{...search, mode: 'fails'}, tool({})])).toBe('Model calls are paid.');
  });
});
