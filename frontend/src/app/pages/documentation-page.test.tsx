import {renderToStaticMarkup} from 'react-dom/server';
import {RouterProvider} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import {router} from '../router';

// Exercise the real route tree without a browser, session, or organization provider.
vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>();
  return {...actual, createBrowserRouter: actual.createMemoryRouter};
});

async function read(path: string) {
  await router.navigate(path);
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

describe('public documentation', () => {
  it.each([
    ['', 'AskBase documentation'],
    ['/setup', 'Create the first organization'],
    ['/setup#docker', './setup.sh'],
    ['/setup#https', './setup.sh https askbase.example.com'],
    ['/sources', 'Check a cited answer'],
    ['/evaluations', 'Prepare questions'],
    ['/publishing', '/a/YOUR_ORG_ID'],
    ['/widget', 'data-assistant=&quot;YOUR_ORG_ID&quot;'],
    ['/api#authentication', 'Authorization: Bearer $ASKBASE_API_KEY'],
    ['/api/feedback', '/api/v1/responses/$EXCHANGE_ID/feedback'],
    ['/api/errors', 'VISITOR_RATE_LIMIT'],
  ])('renders /documentation%s outside the private workspace', async (suffix, content) => {
    const html = await read('/documentation' + suffix);
    expect(router.state.matches).toHaveLength(1);
    expect(html).toContain(content);
    expect(html).toContain('href="/documentation/setup"');
    expect(html).toContain('href="/documentation/api"');
    expect(html).toContain('aria-current="page"');
    expect(html).not.toContain('Opening workspace');
  });

  it('keeps unknown topics in the public section', async () => {
    expect(await read('/documentation/missing')).toContain('Back to documentation');
  });

  it('still gates private pages', async () => {
    expect(await read('/ingestion')).toContain('Opening workspace');
  });
});
