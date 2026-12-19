import type {Version} from '@/lib/api/versions';

/** A version for tests. Everything but the number can be overridden. */
export const version = (number: number, overrides: Partial<Version> = {}): Version => ({
  number, name: `Version ${number}`, note: null, snapshot: number, createdAt: '2026-12-13', passageCount: 12, inUse: false,
  settings: {chatModel: 'a/b', embeddingModel: 'c/d', chunkSize: 1000, chunkOverlap: 150, topK: 5, instructions: ''},
  tools: {knowledge: true, web: [], webCallLimit: 3, operations: []},
  ...overrides,
});
