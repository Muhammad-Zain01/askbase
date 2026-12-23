import {expect, it} from 'vitest';
import {monidConnector, twentyConnector} from '@/features/tools/own-app-fixture';
import type {ToolCatalog} from '@/lib/api/tools';
import {APPS, appConnector, appStatus, byCategory, reachText} from './apps';

const app = (id: string) => APPS.find((item) => item.id === id)!;
const catalog = (change: Partial<ToolCatalog>) => ({integrations: [], connectors: [], ...change}) as unknown as ToolCatalog;

it('knows an app with its own tools by its connection and a web app by its integration', () => {
  const integration = (verified: boolean) => ({id: 'firecrawl', connected: true, verified}) as ToolCatalog['integrations'][number];
  expect(appStatus(catalog({}), app('twenty'))).toBeUndefined();
  expect(appStatus(catalog({}), app('firecrawl'))).toBeUndefined();
  const data = catalog({integrations: [integration(false)], connectors: [{...twentyConnector, id: 'x', kind: 'api'}, twentyConnector]});
  expect(appConnector(data, app('twenty'))?.id).toBe('crm');
  expect(appStatus(data, app('twenty'))).toEqual({label: 'Connected', tone: 'success'});
  expect(appStatus(data, app('firecrawl'))).toEqual({label: 'Needs test', tone: 'warning'});
});

it('says what a key can and cannot read', () => {
  expect(reachText({people: true, companies: true, tasks: true})).toBe('This key can read people, companies and tasks.');
  expect(reachText({people: true, tasks: false, notes: false})).toBe('This key can read people. It cannot read tasks or notes.');
});

it('lists Monid under a category of its own and connects it with a key alone', () => {
  expect(byCategory().map(([category, apps]) => [category, apps.map(({id}) => id)])).toContainEqual(['Data & research', ['monid']]);
  expect(APPS.filter(({keyOnly}) => keyOnly).map(({id}) => id)).toEqual(['monid']);
  expect(appStatus(catalog({}), app('monid'))).toBeUndefined();
  expect(appStatus(catalog({connectors: [monidConnector]}), app('monid'))?.label).toBe('Connected');
});
