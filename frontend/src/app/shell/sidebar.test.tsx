import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {TooltipProvider} from '@/ui/tooltip';
import {GROUPS, pagesFor} from '../routes';
import {Sidebar} from './sidebar';

vi.mock('@/features/jobs/jobs-context', () => ({useJobs: () => ({activeCount: 2})}));
vi.mock('@/features/ingestion/ingestion-context', () => ({useIngestion: () => ({summary: {pending: 0}})}));
vi.mock('@/features/auth/auth-context', () => ({useAuth: () => ({user: {name: 'Example Person', email: 'person@example.org'}, signOut: vi.fn()})}));
vi.mock('@/features/release/release-context', () => ({useRelease: () => ({})}));
vi.mock('@/features/organizations/organization-context', () => ({
  useIsAdmin: () => true,
  useOrganizations: () => ({organizations: [], current: {id: 'demo', name: 'Example'}, select: vi.fn()}),
}));

const pages = GROUPS.flatMap((group) => pagesFor(group, true));

function render(collapsed: boolean) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/settings']}>
      <TooltipProvider><Sidebar collapsed={collapsed} /></TooltipProvider>
    </MemoryRouter>,
  );
}

it('keeps every page, the organization and the account reachable by name when collapsed', () => {
  const html = render(true);
  for (const {path, label} of pages) {
    const name = path === '/jobs' ? 'Jobs, 2 active' : label;
    expect(html).toMatch(new RegExp(`<a[^>]*aria-label="${name}"[^>]*href="${path}"`));
    expect(html).not.toContain(`>${label}</span>`);
  }
  expect(html).toContain('aria-label="AskBase"');
  expect(html).toContain('aria-label="Organization: Example"');
  expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  expect(html).toContain('aria-label="Account menu"');
  expect(html).not.toContain('>Example Person</span>');
});

it('shows the names when expanded, and ends with the account', () => {
  const html = render(false);
  for (const {label} of pages) expect(html).toContain(`>${label}</span>`);
  expect(html.match(/aria-current="page"/g)).toHaveLength(1);
  expect(html.indexOf('aria-label="Account menu"')).toBeGreaterThan(html.lastIndexOf('</nav>'));
  expect(html).toContain('>Example Person</span>');
});
