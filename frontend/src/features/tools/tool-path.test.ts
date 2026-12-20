import {expect, it} from 'vitest';
import {connectorPath, KNOWLEDGE_PATH, WEB_SEARCH_PATH, webSearchPath} from './tool-path';

it('gives every tool a deep-linkable address of its own', () => {
  expect(KNOWLEDGE_PATH).toBe('/tools/knowledge-retrieval');
  expect(WEB_SEARCH_PATH).toBe('/tools/web-search');
  expect(connectorPath({id: 'abc', kind: 'api'})).toBe('/tools/custom-api/abc');
  expect(connectorPath({id: 'abc', kind: 'mcp'})).toBe('/tools/mcp/abc');
  expect(webSearchPath('firecrawl')).toBe('/tools/web-search?integration=firecrawl');
});

it('encodes what an id could do to an address', () => {
  expect(connectorPath({id: '../x?y#z', kind: 'api'})).toBe('/tools/custom-api/..%2Fx%3Fy%23z');
  expect(webSearchPath('a&b=c')).toBe('/tools/web-search?integration=a%26b%3Dc');
});
