// A tiny, dependency-free tokenizer for the code samples in the documentation. It only tints what helps a reader
// scan an example (strings, comments, keywords, numbers, JSON keys); anything it does not recognise stays plain.

export type Language = 'bash' | 'javascript' | 'python' | 'json' | 'html' | 'text';
export type TokenKind = 'string' | 'comment' | 'keyword' | 'number' | 'property';
export interface Token {text: string; kind?: TokenKind}

const KEYWORDS: Record<Language, string> = {
  bash: 'curl|export|cd|git|ssh|echo',
  javascript: 'const|let|await|async|new|if|throw|return|import|from|export|function',
  python: 'import|from|if|raise|return|def|None|True|False|print',
  json: 'true|false|null',
  html: '',
  text: '',
};

const COMMENT: Partial<Record<Language, string>> = {bash: '#[^\\n]*', javascript: '//[^\\n]*', python: '#[^\\n]*', html: '<!--[\\s\\S]*?-->'};
const STRING = '"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`';

const matchers = new Map<Language, RegExp | null>();

function matcherFor(language: Language): RegExp | null {
  if (language === 'text') return null;
  let matcher = matchers.get(language);
  if (matcher === undefined) {
    const keywords = KEYWORDS[language];
    const parts = [
      COMMENT[language] && `(?<comment>${COMMENT[language]})`,
      `(?<string>${STRING})`,
      keywords && `(?<keyword>\\b(?:${keywords})\\b)`,
      '(?<number>\\b\\d+(?:\\.\\d+)?\\b)',
    ].filter(Boolean);
    matcher = new RegExp(parts.join('|'), 'g');
    matchers.set(language, matcher);
  }
  return matcher;
}

/** Splits code into tokens. Joining every token's text gives back the input exactly. */
export function tokenize(code: string, language: Language): Token[] {
  const matcher = matcherFor(language);
  if (!matcher) return [{text: code}];
  const tokens: Token[] = [];
  let last = 0;
  for (const match of code.matchAll(matcher)) {
    const groups = match.groups ?? {};
    const kind = (['comment', 'string', 'keyword', 'number'] as const).find(name => groups[name] !== undefined);
    if (!kind || match.index === undefined) continue;
    if (match.index > last) tokens.push({text: code.slice(last, match.index)});
    // A JSON string followed by a colon is a key, not a value.
    const isKey = language === 'json' && kind === 'string' && /^\s*:/.test(code.slice(match.index + match[0].length));
    tokens.push({text: match[0], kind: isKey ? 'property' : kind});
    last = match.index + match[0].length;
  }
  if (last < code.length) tokens.push({text: code.slice(last)});
  return tokens;
}
