import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {VersionsTable} from './versions-table';
import {version} from './version-fixtures';

const newest = version(2, {name: 'December update', note: 'Adds the refund policy', inUse: true});
const previous = version(1);

it('shows every name and note, marks the newest and offers a menu on every version', () => {
  const html = renderToStaticMarkup(<VersionsTable versions={[newest, previous]} onRename={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} />);
  expect(html).toContain('December update');
  expect(html).toContain('Adds the refund policy');
  expect(html.match(/Latest/g)).toHaveLength(1);
  expect(html).toContain('Actions for Version 1 (#1)');
  expect(html).toContain('Actions for December update (#2)');
});

it('says which snapshot a version shares only when it is not its own', () => {
  const html = renderToStaticMarkup(<VersionsTable versions={[version(3, {snapshot: 1}), version(1)]} />);
  expect(html.match(/Knowledge from #1/g)).toHaveLength(1);
});

it('lists what each version answers with, and nothing for a tool it does not have', () => {
  const tools = {knowledge: true, web: ['search_news' as const], webCallLimit: 2, operations: [{connectorId: 'c', connectorName: 'Orders', kind: 'api' as const, name: 'lookup', method: null}]};
  const html = renderToStaticMarkup(<VersionsTable versions={[version(2, {tools}), version(1)]} />);
  expect(html).toContain('News search');
  expect(html).toContain('Orders: lookup');
  expect(html).toContain('up to 2 web calls per answer');
  expect(html.match(/>Knowledge</g)).toHaveLength(2);
  expect(html.match(/up to \d web calls/g)).toHaveLength(1);
});

it('hides version controls for members', () => {
  expect(renderToStaticMarkup(<VersionsTable versions={[newest, previous]} />)).not.toContain('Actions for ');
});

it('still offers rename and save for the only version', () => {
  expect(renderToStaticMarkup(<VersionsTable versions={[newest]} onRename={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} />)).toContain('Actions for ');
});
