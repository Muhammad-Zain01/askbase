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
    expect(router.routes.map(route => route.path)).toEqual(['/a/:orgId', undefined]);
    await router.navigate('/a/example');
    expect(renderToStaticMarkup(<RouterProvider router={router} />)).toContain('Loading assistant');
  });

  it.each(['/dashboard', '/ingestion', '/assistant', '/unknown/path'])('checks the session for %s', async path => {
    await router.navigate(path);
    expect(renderToStaticMarkup(<RouterProvider router={router} />)).toContain('Opening workspace');
  });
});
