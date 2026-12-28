import {TooltipProvider} from '@/ui/tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {SettingsPage} from './settings-page';

vi.mock('@/features/organizations/organization-context', () => ({
  useOrgId: () => 'demo',
  useOrganizations: () => ({current: {name: 'Example'}, rename: vi.fn()}),
}));
vi.mock('@/features/jobs/jobs-context', () => ({useJobs: () => ({reload: vi.fn()})}));

function render(hash: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/settings' + hash]}>
      <TooltipProvider><SettingsPage /></TooltipProvider>
    </MemoryRouter>,
  );
}

it.each([
  ['', 'organization'],
  ['#unknown', 'organization'],
  ['#provider', 'provider'],
  ['#indexing', 'indexing'],
  ['#integrations', 'integrations'],
  ['#mcp', 'mcp'],
  ['#keys', 'keys'],
  ['#observability', 'observability'],
])('opens the right settings tab for /settings%s', (hash, section) => {
  const html = render(hash);
  expect(html).toContain('About Settings');
  expect(html).not.toContain('Manage preferences and connected services');
  expect(html.match(/role="tab"/g)).toHaveLength(7);
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html).toContain(`role="tabpanel" aria-labelledby="settings-tab-${section}"`);
  expect(html.includes('Loading API keys')).toBe(section === 'keys');
  expect(html.includes('Loading MCP keys')).toBe(section === 'mcp');
  expect(html.includes('Loading observability')).toBe(section === 'observability');
  expect(html.includes('Loading settings')).toBe(section === 'provider' || section === 'indexing');
  expect(html.includes('Open Tools')).toBe(section === 'integrations');
});
