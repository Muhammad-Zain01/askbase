import {describe, expect, it} from 'vitest';
import {answerChanges, formFromVersion, validateVersion} from './version-form';
import {version} from './version-fixtures';

describe('version form', () => {
  it('requires a name for a published version and caps the name and note', () => {
    const empty = formFromVersion();
    expect(validateVersion(empty, false).name).toBeDefined();
    expect(validateVersion({...empty, name: '   '}, false).name).toBeDefined();
    expect(validateVersion({...empty, name: 'Guide'}, false)).toEqual({});
    expect(validateVersion({...empty, name: 'x'.repeat(81)}, false).name).toBeDefined();
    expect(validateVersion({...empty, name: 'Guide', note: 'x'.repeat(501)}, false).note).toBeDefined();
  });

  it('starts a saved version from the source settings and validates them', () => {
    const source = version(2, {settings: {...version(2).settings, instructions: 'Be brief.', topK: 4}});
    const form = {...formFromVersion(source), name: 'Copy'};
    expect(form).toMatchObject({instructions: 'Be brief.', chatModel: 'a/b', topK: '4'});
    expect(validateVersion(form, true)).toEqual({});
    expect(validateVersion({...form, topK: '0'}, true).topK).toBeDefined();
    expect(validateVersion({...form, topK: '21'}, true).topK).toBeDefined();
    expect(validateVersion({...form, chatModel: 'nomodel'}, true).chatModel).toBeDefined();
    expect(validateVersion({...form, instructions: 'x'.repeat(2001)}, true).instructions).toBeDefined();
  });

  it('sends only the answer settings that changed and never an indexing field', () => {
    const source = version(2);
    const form = {...formFromVersion(source), name: 'Copy'};
    expect(answerChanges(source, form)).toEqual({});
    expect(answerChanges(source, {...form, topK: '2', instructions: ' Short. '})).toEqual({topK: 2, instructions: 'Short.'});
    expect(Object.keys(answerChanges(source, {...form, chatModel: 'x/y'}))).toEqual(['chatModel']);
  });
});
