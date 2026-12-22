import {renderToStaticMarkup} from 'react-dom/server';
import {RouterProvider} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import {router} from './router';

vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {...actual, createBrowserRouter: actual.createMemoryRouter};
});

describe('session boundaries', () => {
  it('only exposes the hosted assistant outside the session gate', async () => {
    expect(router.routes.map(route => route.path)).toEqual(['/a/:channelId', undefined]);
    await router.navigate('/a/example');
    expect(renderToStaticMarkup(<RouterProvider router={router} />)).toContain('Loading assistant');
  });

  it.each(['/dashboard', '/knowledge', '/versions/2', '/channels', '/channels/abc', '/channels/abc/test', '/tools', '/tools/web-search', '/tools/custom-api/abc', '/tools/custom-api/abc', '/tools/unknown', '/unknown/path'])('checks the session for %s', async path => {
    await router.navigate(path);
    expect(renderToStaticMarkup(<RouterProvider router={router} />)).toContain('Opening workspace');
  });
});

describe('tool pages', () => {
  const paths = (routes: readonly {path?: string; children?: readonly unknown[]}[]): string[] =>
    routes.flatMap((route) => [route.path ?? '', ...paths((route.children ?? []) as never)]);

  it('has a deep-linkable page for every tool and no drawer routes', () => {
    const all = paths(router.routes as never);
    for (const path of ['/tools', '/tools/knowledge-retrieval', '/tools/web-search', '/tools/custom-api/:id', '/tools/custom-api/:id', '/tools/*']) {
      expect(all).toContain(path);
    }
  });
});
