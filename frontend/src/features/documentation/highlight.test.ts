import {describe, expect, it} from 'vitest';
import {tokenize} from './highlight';

const kinds = (code: string, language: Parameters<typeof tokenize>[1]) =>
  tokenize(code, language).filter(token => token.kind).map(token => [token.kind, token.text]);

describe('tokenize', () => {
  it('is lossless', () => {
    const code = 'curl "https://askbase.example.com" # note\n  -d \'{"a": 1}\'';
    expect(tokenize(code, 'bash').map(token => token.text).join('')).toBe(code);
  });

  it('marks JSON keys apart from values', () => {
    expect(kinds('{"id": "x", "n": 21, "ok": true}', 'json')).toEqual([
      ['property', '"id"'], ['string', '"x"'], ['property', '"n"'], ['number', '21'], ['property', '"ok"'], ['keyword', 'true'],
    ]);
  });

  it('keeps a hash inside a string out of the comment', () => {
    expect(kinds('echo "a#b" # real', 'bash')).toEqual([['keyword', 'echo'], ['string', '"a#b"'], ['comment', '# real']]);
  });

  it('leaves plain text alone', () => {
    expect(tokenize('const x = 1', 'text')).toEqual([{text: 'const x = 1'}]);
  });

  it('tints JavaScript keywords and comments', () => {
    expect(kinds('const a = await f(); // done', 'javascript')).toEqual([['keyword', 'const'], ['keyword', 'await'], ['comment', '// done']]);
  });
});
