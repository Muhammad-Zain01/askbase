import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {ReleaseContext, type ReleaseValue} from './release-context';
import {TooltipProvider} from '@/ui/tooltip';
import {UpdateNotice} from './update-notice';

const update = {version: '0.3.0', publishedAt: '2026-12-22T12:00:00Z', notes: 'Notes', url: 'https://github.com/example'};

function render(value: Partial<ReleaseValue>, collapsed = false) {
  return renderToStaticMarkup(
    <ReleaseContext value={{current: '0.2.1', update, dismissed: false, dismiss: vi.fn(), open: vi.fn(), ...value}}><TooltipProvider><UpdateNotice collapsed={collapsed} /></TooltipProvider></ReleaseContext>,
  );
}

it('names the new version and can be closed', () => {
  const html = render({});
  expect(html).toContain('AskBase v0.3.0');
  expect(html).toContain('What’s new');
  expect(html).toContain('aria-label="Dismiss update"');
});

it('is one named icon in the collapsed sidebar', () => {
  const html = render({}, true);
  expect(html).toContain('aria-label="Update available: AskBase v0.3.0"');
  expect(html).not.toContain('Dismiss update');
  expect(render({dismissed: true}, true)).toBe('');
});

it.each([
  ['before the check answers, and for members', {current: undefined, update: undefined}],
  ['when up to date', {update: null}],
  ['once dismissed', {dismissed: true}],
])('shows nothing %s', (_, value) => {
  expect(render(value)).toBe('');
});
