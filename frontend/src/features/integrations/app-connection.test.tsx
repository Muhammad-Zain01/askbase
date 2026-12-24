import {renderToStaticMarkup} from 'react-dom/server';
import * as Tooltip from '@radix-ui/react-tooltip';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {monidConnector, twentyConnector} from '@/features/tools/own-app-fixture';
import type {Connector} from '@/lib/api/tools';
import {AppConnection} from './app-connection';
import {APPS} from './apps';

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));

const render = (id: string, item?: Connector) => renderToStaticMarkup(
  <MemoryRouter><Tooltip.Provider><AppConnection app={APPS.find((app) => app.id === id)!} item={item} reload={vi.fn()} close={vi.fn()} /></Tooltip.Provider></MemoryRouter>);

it('asks for a key alone when the app has one address', () => {
  const html = render('monid');
  expect(html).not.toContain('Base URL');
  expect(html.match(/<input/g)).toHaveLength(1);
  expect(html).toContain('https://app.monid.ai/access/api-keys');
  expect(html).toContain('Connect Monid');
  expect(render('twenty')).toContain('Base URL');
});

it('never fills a saved key in, and can test and disconnect', () => {
  for (const [id, item] of [['monid', monidConnector], ['twenty', twentyConnector]] as const) {
    const html = render(id, item);
    expect(html).toContain('New API key');
    expect(html).not.toMatch(/type="password"[^>]*value="[^"]/);
    expect(html).toContain('Test connection');
    expect(html).toContain('Disconnect');
  }
});
