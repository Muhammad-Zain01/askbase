import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {AccountMenu} from './account-menu';

vi.mock('./auth-context', () => ({useAuth: () => ({user: {name: 'Example Person', email: 'person@example.org'}, signOut: vi.fn()})}));

it('names the menu and the person, and keeps the address for the open menu', () => {
  const html = renderToStaticMarkup(<AccountMenu />);
  expect(html).toContain('aria-label="Account menu"');
  expect(html).toContain('>Example Person</span>');
  expect(html).not.toContain('person@example.org');
});
