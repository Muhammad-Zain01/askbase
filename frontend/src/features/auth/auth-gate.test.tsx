import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter, Route, Routes} from 'react-router';
import {describe, expect, it, vi} from 'vitest';
import {LoginPage} from '@/app/pages/login-page';
import {SetupPage} from '@/app/pages/setup-page';
import {CreateOrganizationPage} from '@/app/pages/create-organization-page';
import {OrganizationContext} from '@/features/organizations/organization-context';
import type {AuthStatus} from '@/lib/api';
import {AuthGate} from './auth-gate';

const state = vi.hoisted((): AuthStatus => ({setupRequired: false, user: null}));
vi.mock('@/lib/use-resource', () => ({
  useResource: (key: string) => ({
    data: key === 'auth' ? state : {
      providers: [{id: 'openai', name: 'OpenAI', roles: ['chat', 'embedding', 'generator', 'judge'], chat_models: ['openai/example']}],
      embedding_models: ['test'], chunk_size: 1000, chunk_overlap: 100,
    },
  }),
}));

// Server rendering doesn't run effects. Capture the destination of each router redirect.
vi.mock('react-router', async importOriginal => ({
  ...await importOriginal<typeof import('react-router')>(),
  Navigate: ({to, state, replace}: {to: string; state?: {from?: string}; replace?: boolean}) =>
    <span data-redirect={to} data-from={state?.from} data-replace={replace} />,
}));

function screen(path: string, status: 'guest' | 'fresh' | 'signed-in', from?: string) {
  state.setupRequired = status === 'fresh';
  state.user = status === 'signed-in' ? {id: 'u', name: 'Alex', email: 'alex@example.com'} : null;
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[from ? {pathname: path, state: {from}} : path]}>
      <Routes>
        <Route element={<AuthGate />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<SetupPage />} />
          <Route path="/organizations/new" element={
            <OrganizationContext.Provider value={{organizations: [], current: null, select: vi.fn(), create: vi.fn(), rename: vi.fn()}}>
              <CreateOrganizationPage />
            </OrganizationContext.Provider>
          } />
          <Route path="*" element={<main>Private workspace</main>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('workspace entry', () => {
  it.each(['/dashboard', '/knowledge', '/knowledge/sources/source-1', '/organizations/new', '/evaluations/questions?status=approved#review'])('redirects guests from %s and remembers the entire address', path => {
    const html = screen(path, 'guest');
    expect(html).toContain('data-redirect="/login"');
    expect(html).toContain('data-replace="true"');
    expect(html).toContain(`data-from="${path}"`);
    expect(html).not.toMatch(/Private workspace|Sign in|Owner account|Organization name/);
  });

  it('only offers sign-in on the login page and masks the password', () => {
    const html = screen('/login', 'guest');
    expect(html).toContain('Sign in');
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="current-password"');
    expect(html).toContain('Show password');
    expect(html).not.toMatch(/Private workspace|Owner account|Sign up/i);
    expect(screen('/setup', 'guest')).toContain('data-redirect="/login"');
  });

  it.each(['/knowledge', '/knowledge/sources/source-1'])('preserves %s across first-run setup', path => {
    expect(screen(path, 'fresh')).toContain(`data-from="${path}"`);
    expect(screen('/setup', 'signed-in', path)).toContain(`data-redirect="${path}"`);
  });

  it('sends new installations to the owner step and skips it for signed-in users', () => {
    expect(screen('/knowledge', 'fresh')).toContain('data-redirect="/setup"');
    expect(screen('/login', 'fresh')).toContain('data-redirect="/setup"');
    const first = screen('/setup', 'fresh');
    expect(first).toContain('Step 1 of 4');
    expect(first).toContain('autoComplete="new-password"');
    const additional = screen('/organizations/new', 'signed-in');
    expect(additional).toContain('Step 1 of 3');
    expect(additional).toContain('Organization name');
    expect(additional).not.toMatch(/type="password"|Cancel/);
  });

  it('resumes a local page after login and defaults to Dashboard for direct or external destinations', () => {
    const path = '/evaluations/questions?status=approved#review';
    expect(screen('/login', 'signed-in', path)).toContain(`data-redirect="${path}"`);
    for (const from of [undefined, 'https://example.org/', '//example.org/']) {
      expect(screen('/login', 'signed-in', from)).toContain('data-redirect="/dashboard"');
    }
    expect(screen('/setup', 'signed-in')).toContain('data-redirect="/dashboard"');
    expect(screen('/knowledge', 'signed-in')).toContain('Private workspace');
  });
});
