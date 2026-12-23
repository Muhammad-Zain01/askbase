import {renderToStaticMarkup} from 'react-dom/server';
import {MemoryRouter} from 'react-router';
import {expect, it, vi} from 'vitest';
import {TooltipProvider} from '@/ui/tooltip';
import {AccountPage} from './account-page';

vi.mock('@/features/auth/auth-context', () => ({useAuth: () => ({user: {name: 'Example Person', email: 'person@example.org'}})}));

it.each([
  ['', 'profile'],
  ['#unknown', 'profile'],
  ['#password', 'password'],
  ['#sign-ins', 'sign-ins'],
])('opens the right account tab for /account%s', (hash, section) => {
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={['/account' + hash]}>
      <TooltipProvider><AccountPage /></TooltipProvider>
    </MemoryRouter>,
  );
  expect(html.match(/role="tab"/g)).toHaveLength(3);
  expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  expect(html).toContain(`role="tabpanel" aria-labelledby="account-tab-${section}"`);
  expect(html.includes('person@example.org')).toBe(section === 'profile');
  expect(html.includes('<div hidden="">')).toBe(section !== 'password');
  expect(html.includes('Loading sign-ins')).toBe(section === 'sign-ins');
});
