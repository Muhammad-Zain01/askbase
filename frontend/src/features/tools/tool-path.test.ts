import {expect, it} from 'vitest';
import {appPath, connectorPath, KNOWLEDGE_PATH} from './tool-path';

it('gives every tool its own address and encodes ids', () => {
  expect(KNOWLEDGE_PATH).toBe('/tools/knowledge-retrieval');
  expect(appPath('firecrawl')).toBe('/tools/apps/firecrawl');
  expect(appPath('a/b')).toBe('/tools/apps/a%2Fb');
  expect(connectorPath({id: 'a/b'})).toBe('/tools/custom-api/a%2Fb');
});
