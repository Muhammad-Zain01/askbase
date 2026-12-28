import {describe, expect, it} from 'vitest';
import type {ToolCatalog} from '@/lib/api/tools';
import {monidConnector, twentyConnector} from '@/features/tools/own-app-fixture';
import {version} from './version-fixtures';
import {choices, frozenSelection, operationKey, sameSelection, selectionFromVersion, selectionToSave, toolChoice, toolOptions, toolSummary, type ToolOptions, type ToolSelection} from './version-tools';

const integration = (id: string, verified = true) => ({id, verified}) as ToolCatalog['integrations'][number];
const connector = (tools: {name: string; enabled: boolean; changed?: boolean}[], method: string | null = 'GET') =>
  ({id: 'c1', name: 'Orders', kind: 'api', tools: tools.map((tool) => ({description: 'Read', changed: false, method, ...tool}))}) as ToolCatalog['connectors'][number];
const catalog = (changes: Partial<ToolCatalog> = {}) => ({
  integrations: [integration('contextdev'), integration('firecrawl', false)], connectors: [],
  scraper: null, search_web: 'contextdev', search_news: 'firecrawl', map_site: null, crawl_site: null, research_web: null, ...changes,
}) as ToolCatalog;

describe('version tools', () => {
  it('offers only active web capabilities and reviewed operations, all unchecked, with knowledge on', () => {
    const options = toolOptions(catalog({connectors: [connector([{name: 'lookup', enabled: true}, {name: 'off', enabled: false}, {name: 'drifted', enabled: true, changed: true}])]}));
    expect(options.web.map(({id}) => id)).toEqual(['search_web']);
    expect(options.operations.map(({key, method}) => [key, method])).toEqual([[operationKey('c1', 'lookup', 'GET'), 'GET']]);
    expect(selectionFromVersion()).toEqual({knowledge: true, web: [], webCallLimit: null, operations: []});
  });

  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])('shows %s on a Custom API operation and never checks it beforehand', (method) => {
    const options = toolOptions(catalog({connectors: [connector([{name: 'request', enabled: true}], method)]}));
    expect(options.operations[0]?.method).toBe(method);
    expect(selectionFromVersion().operations).toEqual([]);
    expect(toolChoice(selectionFromVersion(), options).operations).toEqual([]);
  });

  it('starts Save as new version from the source and keeps a tool that was since removed from Tools', () => {
    const source = version(2, {tools: {knowledge: false, web: ['search_news'], webCallLimit: 2, operations: [{connectorId: 'gone', connectorName: 'Old', kind: 'api', name: 'lookup', method: 'GET'}]}});
    const selection = selectionFromVersion(source);
    expect(selection).toEqual({knowledge: false, web: ['search_news'], webCallLimit: 2, operations: [operationKey('gone', 'lookup', 'GET')]});
    const options = toolOptions(catalog(), source);
    expect(options.web.map(({id}) => id)).toEqual(['search_web', 'search_news']);
    expect(toolChoice(selection, options)).toEqual({knowledge: false, web: ['search_news'], webCallLimit: 2, operations: [{connectorId: 'gone', name: 'lookup'}]});
    expect(toolChoice({...selection, webCallLimit: 4}, options).webCallLimit).toBe(4);
    expect(toolChoice({...selection, web: []}, options)).not.toHaveProperty('webCallLimit');
  });

  it('groups web tools under the app that serves them now', () => {
    const named = {...integration('contextdev'), name: 'Context.dev'};
    const source = version(2, {tools: {knowledge: true, web: ['map_site'], webCallLimit: 2, operations: []}});
    expect(toolOptions(catalog({integrations: [named]}), source).web.map(({id, group}) => [id, group])).toEqual([['search_web', 'Context.dev'], ['map_site', 'Web tools']]);
  });

  it('sends only what is checked and summarises a version', () => {
    const options = toolOptions(catalog());
    expect(toolChoice({knowledge: true, web: ['search_web', 'map_site'], webCallLimit: null, operations: ['x/y']}, options)).toEqual({knowledge: true, web: ['search_web'], operations: []});
    expect(toolSummary(version(1).tools)).toEqual(['Knowledge']);
    expect(toolSummary({knowledge: true, web: ['search_web'], webCallLimit: 3, operations: [{connectorId: 'c1', connectorName: 'Orders', kind: 'api', name: 'lookup', method: null}]})).toEqual(['Knowledge', 'General search', 'Orders: lookup']);
  });
});

it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('requires a fresh choice for %s even when saving a version', method => {
  const source = version(1, {tools: {knowledge: true, web: [], webCallLimit: 2, operations: [
    {connectorId: 'c1', connectorName: 'Orders', kind: 'api', name: 'request', method},
    {connectorId: 'c2', connectorName: 'View', kind: 'api', name: 'request', method: 'GET'},
  ]}});
  for (const live of [undefined, catalog({connectors: [connector([{name: 'request', enabled: true}], method)]})]) {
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
  const live = catalog({connectors: [connector([{name: 'request', enabled: true}], 'POST')]});
  const options = toolOptions(live, source);
  expect(options.operations[0]?.method).toBe('POST');
  expect(toolChoice(selection, options).operations).toEqual([]);
});

describe('the tools of a saved version', () => {
  const operation = (connectorId: string, method: string) => ({connectorId, connectorName: connectorId, kind: 'api' as const, name: 'request', method});
  const source = version(2, {tools: {knowledge: true, web: ['search_web', 'scraper'], webCallLimit: 2, operations: [operation('read', 'GET'), operation('write', 'POST')]}});
  const read = operationKey('read', 'request', 'GET'), write = operationKey('write', 'request', 'POST');

  it('shows every frozen tool, writes included, and asks again for the writes when saving', () => {
    expect(frozenSelection(source).operations).toEqual([read, write]);
    expect(selectionToSave(source)).toEqual({tools: selectionFromVersion(source), confirm: [write]});
  });

  it('keeps every tool it had, writes included, when one is removed on its page', () => {
    const options = toolOptions(undefined, source);
    const search = choices(options, frozenSelection(source)).find(({key}) => key === 'search_web')!;
    expect(toolChoice(search.toggle(false), options)).toEqual({knowledge: true, web: ['scraper'], webCallLimit: 2, operations: [
      {connectorId: 'read', name: 'request'}, {connectorId: 'write', name: 'request'},
    ]});
  });

  it('notices a change whatever the order, and ignores the web limit without web tools', () => {
    const saved = frozenSelection(source);
    expect(sameSelection(saved, {...saved, web: ['scraper', 'search_web'], operations: [write, read]})).toBe(true);
    expect(sameSelection(saved, {...saved, knowledge: false})).toBe(false);
    expect(sameSelection(saved, {...saved, webCallLimit: 4})).toBe(false);
    expect(sameSelection({...saved, web: []}, {...saved, web: [], webCallLimit: 4})).toBe(true);
  });
});

it('names an app’s tools, groups them under the app and says who can use them', () => {
  const live = catalog({connectors: [{...twentyConnector, tools: twentyConnector.tools.map((tool) => ({...tool, enabled: true}))}]});
  expect(toolOptions(live).operations.map(({group, label, badge, method}) => [group, label, badge, method])).toEqual([
    ['Twenty', 'Find people', 'Members only', 'GET'], ['Twenty', 'Create a person', 'Visitors too', 'POST'],
    ['Twenty', 'Find tasks', 'Members only', 'GET'], ['Twenty', 'Create a task', 'Members only', 'POST'],
  ]);
  const frozen = {connectorId: 'gone', connectorName: 'Twenty', kind: 'twenty' as const, name: 'create_person', method: 'POST', label: 'Create a person'};
  const source = version(1, {tools: {knowledge: true, web: [], webCallLimit: 2, operations: [frozen]}});
  expect(toolOptions(undefined, source).operations[0]).toMatchObject({group: 'Twenty', label: 'Create a person'});
  expect(selectionFromVersion(source).operations).toEqual([]);
  expect(toolSummary(source.tools)).toEqual(['Knowledge', 'Twenty: Create a person']);
});

it('never offers a tool that only the workspace Draft chat can use', () => {
  expect(toolOptions(catalog({connectors: [monidConnector]})).operations).toEqual([]);
});

it('adds and removes a tool, and names a Custom API by its connection alone', () => {
  const operation = {key: 'k', connectorId: 'c', connectorName: 'Notes', name: 'request', label: 'Notes: request', group: 'Custom', method: 'POST', badge: 'POST'};
  const options: ToolOptions = {web: [{id: 'search_web', name: 'General search', group: 'Firecrawl'}], operations: [operation]};
  const start: ToolSelection = {knowledge: true, web: [], webCallLimit: null, operations: []};
  const pick = (selection: ToolSelection, label: string, on: boolean) => choices(options, selection).find((item) => item.label === label)!.toggle(on);
  expect(choices(options, start).filter(({on}) => !on).map(({label, group}) => [group, label])).toEqual([['Firecrawl', 'General search'], ['Custom', 'Notes']]);
  const added = pick(pick(start, 'Notes', true), 'General search', true);
  expect(added).toEqual({...start, web: ['search_web'], operations: ['k']});
  expect(pick(pick(added, 'Notes', false), 'Knowledge', false)).toEqual({...start, knowledge: false, web: ['search_web']});
  const two = {...options, operations: [operation, {...operation, key: 'l', name: 'list', label: 'Notes: list'}]};
  expect(choices(two, start).map(({label}) => label)).toContain('Notes: list');
});
