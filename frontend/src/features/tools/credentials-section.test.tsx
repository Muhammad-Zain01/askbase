import {TooltipProvider} from '@/ui/tooltip';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {Connector} from '@/lib/api/tools';
import {CredentialsSection} from './connector-sections';

vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));

const item = (kind: Connector['kind'], headers: string[]): Connector => ({id: 'c', kind, name: 'Orders', url: 'https://orders.example.org', revision: 'r', fields: [], headers, tools: []});

it('asks for every secret header again and never fills one in', () => {
  const html = renderToStaticMarkup(<TooltipProvider><CredentialsSection item={item('api', ['Authorization', 'X-Api-Key'])} /></TooltipProvider>);
  expect(html).toContain('Authorization');
  expect(html).toContain('X-Api-Key');
  expect(html.match(/type="password"/g)).toHaveLength(2);
  expect(html).not.toMatch(/<input[^>]*value=/);
});

it('offers nothing to replace for a Custom API without secrets', () => {
  expect(renderToStaticMarkup(<TooltipProvider><CredentialsSection item={item('api', [])} /></TooltipProvider>)).toBe('');
});
