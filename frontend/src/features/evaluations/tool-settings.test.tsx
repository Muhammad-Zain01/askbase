import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import type {ToolSetting} from '@/lib/api/evaluations';
import {TooltipProvider} from '@/ui/tooltip';
import {ToolSettings} from './tool-settings';

const create: ToolSetting = {
  key: 'twenty.1.create_person', label: 'Create a person', app: 'Twenty', changes_data: true, choices: ['real', 'works', 'fails', 'reply'], mode: 'works', reply: null, reset: false, fields: [],
};
const show = (tool: Partial<ToolSetting>, editable = true) => renderToStaticMarkup(
  <TooltipProvider><ToolSettings loaded={[{...create, ...tool}]} editable={editable} onSave={() => Promise.reject(new Error('unused'))} /></TooltipProvider>);

describe('ToolSettings', () => {
  it('names the tool and its app, with one choice', () => {
    const html = show({});
    expect(html).toMatch(/Create a person.*Twenty.*role="combobox"/s);
    expect(html).not.toContain('Back to Practice');
  });

  it('says why a tool is on Practice again', () => {
    expect(show({reset: true})).toContain('The key or tool changed. Back to Practice.');
  });

  it('shows the saved reply, and no button before it changes', () => {
    const html = show({mode: 'reply', reply: 'No customer found.'});
    expect(html).toContain('No customer found.');
    expect(html).not.toContain('Save reply');
  });

  it('gives no choice for knowledge or a tool that is not tested', () => {
    expect(show({label: 'Knowledge', app: null, choices: ['real'], mode: 'real'})).not.toContain('combobox');
    const monid = show({label: 'Monid', choices: [], mode: null});
    expect(monid).toContain('Not tested');
    expect(monid).not.toContain('combobox');
  });

  it('lets a member read and not change', () => {
    expect(show({}, false)).toMatch(/role="combobox"[^>]*disabled/);
    expect(show({mode: 'reply', reply: 'Text'}, false)).toMatch(/<textarea[^>]*disabled/);
  });
});
