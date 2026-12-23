import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type {LangfuseConnection} from '@/lib/api/observability';
import {TooltipProvider} from '@/ui/tooltip';
import {Observability, ObservabilityForm} from './observability';

const resource = vi.fn();
vi.mock('@/features/organizations/organization-context', () => ({useOrgId: () => 'demo'}));
vi.mock('@/lib/use-resource', () => ({useResource: () => resource() as unknown}));

const saved: LangfuseConnection = {
  baseUrl: 'https://langfuse.example.com', publicKey: 'pk-lf-one', enabled: true, includeContent: false, projectName: 'Support',
  lastSentAt: '2026-12-23T10:00:00+00:00', lastError: null, lastErrorAt: null, updatedAt: '2026-12-23T09:00:00+00:00',
};
const render = (connection: LangfuseConnection | null) =>
  renderToStaticMarkup(<TooltipProvider><ObservabilityForm orgId="demo" saved={connection} onSaved={vi.fn()} /></TooltipProvider>);

it('says what message content includes before it is switched on', () => {
  const html = render(null);
  expect(html).toContain('Private text goes to Langfuse when this is on');
  expect(html.match(/aria-checked="true"/g)).toHaveLength(2); // Langfuse Cloud and Send traces.
  expect(html).toContain('Not connected.');
  expect(html).not.toContain('Disconnect');
});

it('shows a saved connection without its secret', () => {
  const html = render(saved);
  expect(html).toContain('Project Support.');
  expect(html).toContain('Last trace sent');
  expect(html).toContain('value="https://langfuse.example.com"');
  expect(html).toContain('placeholder="Key saved"');
  expect(html).toContain('Connected');
  expect(html).toContain('Disconnect');
});

it('shows why traces are refused only while sending is on', () => {
  const failing = {...saved, lastError: 'Langfuse refused the keys.', lastErrorAt: '2026-12-23T11:00:00+00:00'};
  expect(render(failing)).toContain('Needs attention');
  expect(render(failing)).toContain('Langfuse refused the keys.');
  const off = render({...failing, enabled: false});
  expect(off).toContain('Off');
  expect(off).not.toContain('Langfuse refused the keys.');
});

it('offers a retry when the connection cannot be loaded', () => {
  resource.mockReturnValue({data: undefined, error: 'The server is unavailable.', loading: false, reload: vi.fn()});
  const html = renderToStaticMarkup(<Observability active />);
  expect(html).toContain('The server is unavailable.');
  expect(html).toContain('Try again');
});
