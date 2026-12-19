import {describe, expect, it} from 'vitest';
import type {ToolCatalog} from '@/lib/api/tools';
import {version} from './version-fixtures';
import {operationKey, selectionFromVersion, toolChoice, toolOptions, toolSummary} from './version-tools';

const integration = (id: string, verified = true) => ({id, verified}) as ToolCatalog['integrations'][number];
const connector = (tools: {name: string; enabled: boolean; changed?: boolean}[], kind: 'api' | 'mcp' = 'mcp', method: string | null = null) =>
  ({id: 'c1', name: 'Orders', kind, tools: tools.map((tool) => ({description: 'Read', changed: false, method, ...tool}))}) as ToolCatalog['connectors'][number];
const catalog = (changes: Partial<ToolCatalog> = {}) => ({
  integrations: [integration('contextdev'), integration('firecrawl', false)], connectors: [],
  scraper: null, search_web: 'contextdev', search_news: 'firecrawl', map_site: null, crawl_site: null, research_web: null, ...changes,
}) as ToolCatalog;

describe('version tools', () => {
  it('offers only active web capabilities and reviewed operations, all unchecked, with knowledge on', () => {
    const options = toolOptions(catalog({connectors: [connector([{name: 'lookup', enabled: true}, {name: 'off', enabled: false}, {name: 'drifted', enabled: true, changed: true}])]}));
    expect(options.web.map(({id}) => id)).toEqual(['search_web']);
    expect(options.operations.map(({key, method}) => [key, method])).toEqual([[operationKey('c1', 'lookup'), 'Read-only']]);
    expect(selectionFromVersion()).toEqual({knowledge: true, web: [], webCallLimit: null, operations: []});
  });

  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])('shows %s on a Custom API operation and never checks it beforehand', (method) => {
    const options = toolOptions(catalog({connectors: [connector([{name: 'request', enabled: true}], 'api', method)]}));
    expect(options.operations[0]?.method).toBe(method);
    expect(selectionFromVersion().operations).toEqual([]);
    expect(toolChoice(selectionFromVersion(), options).operations).toEqual([]);
  });

  it('starts Save as new version from the source and keeps a tool that was since removed from Tools', () => {
    const source = version(2, {tools: {knowledge: false, web: ['search_news'], webCallLimit: 2, operations: [{connectorId: 'gone', connectorName: 'Old', kind: 'mcp', name: 'lookup', method: null}]}});
    const selection = selectionFromVersion(source);
    expect(selection).toEqual({knowledge: false, web: ['search_news'], webCallLimit: 2, operations: [operationKey('gone', 'lookup')]});
    const options = toolOptions(catalog(), source);
    expect(options.web.map(({id}) => id)).toEqual(['search_web', 'search_news']);
    expect(toolChoice(selection, options)).toEqual({knowledge: false, web: ['search_news'], webCallLimit: 2, operations: [{connectorId: 'gone', name: 'lookup'}]});
    expect(toolChoice({...selection, webCallLimit: 4}, options).webCallLimit).toBe(4);
    expect(toolChoice({...selection, web: []}, options)).not.toHaveProperty('webCallLimit');
  });

  it('sends only what is checked and summarises a version', () => {
    const options = toolOptions(catalog());
    expect(toolChoice({knowledge: true, web: ['search_web', 'map_site'], webCallLimit: null, operations: ['x/y']}, options)).toEqual({knowledge: true, web: ['search_web'], operations: []});
    expect(toolSummary(version(1).tools)).toEqual(['Knowledge']);
    expect(toolSummary({knowledge: true, web: ['search_web'], webCallLimit: 3, operations: [{connectorId: 'c1', connectorName: 'Orders', kind: 'mcp', name: 'lookup', method: null}]})).toEqual(['Knowledge', 'General search', 'Orders: lookup']);
  });
});

it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('requires a fresh choice for %s even when saving a version', method => {
  const source = version(1, {tools: {knowledge: true, web: [], webCallLimit: 2, operations: [
    {connectorId: 'c1', connectorName: 'Orders', kind: 'api', name: 'request', method},
    {connectorId: 'c2', connectorName: 'View', kind: 'api', name: 'request', method: 'GET'},
  ]}});
  for (const live of [undefined, catalog({connectors: [connector([{name: 'request', enabled: true}], 'api', method)]})]) {
    const options = toolOptions(live, source);
    const selection = selectionFromVersion(source);
    expect(toolChoice(selection, options).operations).toEqual([{connectorId: 'c2', name: 'request'}]);
    expect(toolChoice({...selection, operations: options.operations.map(item => item.key)}, options).operations).toHaveLength(2);
  }
});

it('does not select a write when a delayed catalog replaces a source read', () => {
  const source = version(1, {tools: {knowledge: true, web: [], webCallLimit: 2, operations: [
    {connectorId: 'c1', connectorName: 'Orders', kind: 'api', name: 'request', method: 'GET'},
  ]}});
  const selection = selectionFromVersion(source);
  expect(toolChoice(selection, toolOptions(undefined, source)).operations).toHaveLength(1);
  const live = catalog({connectors: [connector([{name: 'request', enabled: true}], 'api', 'POST')]});
  const options = toolOptions(live, source);
  expect(options.operations[0]?.method).toBe('POST');
  expect(toolChoice(selection, options).operations).toEqual([]);
});

it('keeps only the reviewed Supabase read and never reselects a write', () => {
  const base = {connectorId: 'db', connectorName: 'Intake', kind: 'supabase' as const};
  const source = version(1, {tools: {knowledge: false, web: [], webCallLimit: 2, operations: [
    {...base, method: 'SELECT', effect: 'read', name: 'search', review: 'approved'},
    {...base, method: 'INSERT', effect: 'write', name: 'submit', review: 'write'},
  ]}});
  const selection = selectionFromVersion(source);
  expect(selection.operations).toEqual([operationKey('db', 'search', 'SELECT', 'approved')]);
  const options = (review: string) => toolOptions(catalog({connectors: [{
    ...connector([]), id: 'db', kind: 'supabase', tools: [
      {...connector([{name: 'search', enabled: true}]).tools[0]!, action: 'select', effect: 'read', review},
      {...connector([{name: 'submit', enabled: true}]).tools[0]!, action: 'insert', effect: 'write', review: 'write'},
    ],
  }]}), source);
  expect(toolChoice(selection, options('approved')).operations).toEqual([{connectorId: 'db', name: 'search', review: 'approved'}]);
  expect(toolChoice(selection, options('changed')).operations).toEqual([]);
});
